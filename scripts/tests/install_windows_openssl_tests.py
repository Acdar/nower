import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import install_windows_openssl as openssl  # noqa: E402

FILES = {
    "libcrypto-3.dll": b"new crypto",
    "libssl-3.dll": b"new ssl",
    "LICENSE.txt": b"new license",
}


class WindowsOpenSSLTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()

    def venv(self):
        venv = self.root / "venv"
        site = venv / "Lib" / "site-packages"
        site.mkdir(parents=True)
        (venv / "pyvenv.cfg").touch()
        self.enterContext(patch.object(sys, "prefix", str(venv)))
        self.enterContext(patch.object(sys, "base_prefix", str(self.root / "python")))
        return venv, site

    def test_changed_source_license_rejects_entire_install(self):
        venv, site = self.venv()
        source = self.root / "source"
        source.mkdir()
        for name, data in FILES.items():
            (source / name).write_bytes(data)
        hashes = {
            name: hashlib.sha256(data).hexdigest() for name, data in FILES.items()
        }
        (source / "LICENSE.txt").write_bytes(b"wrong license")
        self.enterContext(patch.object(openssl, "HASHES", hashes))
        self.enterContext(patch.object(sys, "platform", "win32"))
        self.enterContext(patch.object(sys, "version_info", (3, 12, 10)))
        self.enterContext(
            patch.object(openssl.sysconfig, "get_platform", return_value="win-amd64")
        )
        self.enterContext(
            patch.object(
                sys, "argv", ["install", "--source", str(source), "--venv", str(venv)]
            )
        )
        with (
            redirect_stderr(io.StringIO()) as err,
            self.assertRaises(SystemExit) as failure,
        ):
            openssl.main()
        self.assertNotEqual(failure.exception.code, 0)
        self.assertIn("SHA256 for LICENSE.txt", err.getvalue())
        self.assertEqual(list(site.iterdir()), [])

    def test_venv_install_is_repeatable_and_hook_can_be_removed(self):
        venv, site = self.venv()
        base_dlls = Path(sys.base_prefix) / "DLLs"
        base_dlls.mkdir(parents=True)
        for name in ("libcrypto-3.dll", "libssl-3.dll"):
            (base_dlls / name).write_bytes(b"base copy")
        openssl.install_venv(venv, FILES)
        hook = site / openssl.HOOK
        private = site / openssl.PRIVATE_DIR
        self.assertIn(f"{private.name}/bootstrap.py", hook.read_text("ascii"))
        self.assertTrue((private / "bootstrap.py").is_file())
        installed = [hook, *private.iterdir()]
        before = {p: p.stat().st_mtime_ns for p in installed}
        openssl.install_venv(venv, FILES)
        self.assertEqual(before, {p: p.stat().st_mtime_ns for p in installed})
        for name, data in FILES.items():
            self.assertEqual((private / name).read_bytes(), data)
        hook.unlink()
        self.assertEqual(list(site.glob("*.pth")), [])
        for name in ("libcrypto-3.dll", "libssl-3.dll"):
            self.assertEqual((base_dlls / name).read_bytes(), b"base copy")

    def bundle_with_originals(self):
        bundle = self.root / "mower"
        internal = bundle / "_internal"
        (internal / "arknights_mower").mkdir(parents=True)
        for marker in ("base_library.zip", "_ssl.pyd", "arknights_mower/__init__.py"):
            (internal / marker).touch()
        for exe in ("mower.exe", "多开管理器.exe"):
            (bundle / exe).touch()
        self.enterContext(patch.object(openssl, "pe_machine", return_value=0x8664))
        original = {
            "libcrypto-3.dll": b"old crypto",
            "libssl-3.dll": b"old ssl",
            "OpenSSL-LICENSE.txt": b"old license",
        }
        for name, data in original.items():
            (internal / name).write_bytes(data)

        return bundle, original

    def test_bundle_rolls_back_failed_or_interrupted_second_replacement(self):
        bundle, original = self.bundle_with_originals()
        internal = bundle / "_internal"
        replace = Path.replace
        for failure in (PermissionError, KeyboardInterrupt):
            with self.subTest(failure=failure.__name__):

                def fail_second(staged, target):
                    if (
                        staged.name == "libssl-3.dll"
                        and staged.read_bytes() == FILES["libssl-3.dll"]
                    ):
                        self.assertEqual(
                            (target.parent / "libcrypto-3.dll").read_bytes(),
                            FILES["libcrypto-3.dll"],
                        )
                        if failure is KeyboardInterrupt:
                            replace(staged, target)
                        raise failure("injected test failure")
                    return replace(staged, target)

                with (
                    patch.object(Path, "replace", fail_second),
                    self.assertRaises(failure),
                ):
                    openssl.install_bundle(bundle, FILES)
                self.assertFalse((bundle / "_internal.mower-openssl-pending").exists())
                for name, data in original.items():
                    self.assertEqual((internal / name).read_bytes(), data)

    def test_orphaned_pending_directory_requires_rebuild(self):
        bundle, original = self.bundle_with_originals()
        internal = bundle / "_internal"
        pending = bundle / "_internal.mower-openssl-pending"
        internal.rename(pending)
        with self.assertRaisesRegex(ValueError, "(?i)rebuild"):
            openssl.install_bundle(bundle, FILES)
        self.assertFalse(internal.exists())
        for name, data in original.items():
            self.assertEqual((pending / name).read_bytes(), data)

    def conda_bundle(self):
        bundle = (
            Path(self.enterContext(tempfile.TemporaryDirectory())).resolve()
            / "conda-mower"
        )
        internal = bundle / "_internal"
        (internal / "arknights_mower").mkdir(parents=True)
        for marker in (
            "base_library.zip",
            "_ssl.pyd",
            "_hashlib.pyd",
            "arknights_mower/__init__.py",
        ):
            (internal / marker).touch()
        for exe in ("mower.exe", "多开管理器.exe"):
            (bundle / exe).touch()
        original = {
            "libcrypto-3-x64.dll": b"conda crypto",
            "libssl-3-x64.dll": b"conda ssl",
        }
        for name, data in original.items():
            (internal / name).write_bytes(data)
        self.enterContext(patch.object(openssl, "pe_machine", return_value=0x8664))
        return bundle, original

    def patch_windows_x64_cli(self, argv):
        self.enterContext(patch.object(sys, "platform", "win32"))
        self.enterContext(patch.object(sys, "version_info", (3, 12, 13)))
        self.enterContext(
            patch.object(openssl.sysconfig, "get_platform", return_value="win-amd64")
        )
        self.enterContext(patch.object(sys, "argv", argv))

    def test_conda_bundle_passes_without_downloading_when_version_meets_minimum(self):
        cases = (
            ("OpenSSL 3.5.9 1 Apr 2026", (3, 5, 0, 9, 0)),
            ("OpenSSL 3.6.0 1 Oct 2026", (3, 6, 0, 0, 0)),
        )
        for version, version_info in cases:
            with self.subTest(version=version):
                bundle, original = self.conda_bundle()
                internal = bundle / "_internal"
                self.patch_windows_x64_cli(
                    ["install", "--download", "--bundle", str(bundle)]
                )
                with (
                    patch.object(
                        openssl,
                        "verified_source",
                        side_effect=AssertionError("unexpected download"),
                    ),
                    patch.object(
                        openssl,
                        "probe_conda_bundle",
                        return_value=(version, version_info),
                    ) as probe,
                    redirect_stdout(io.StringIO()) as out,
                ):
                    openssl.main()
                probe.assert_called_once_with(internal)
                self.assertIn(version, out.getvalue())
                self.assertIn("Conda", out.getvalue())
                for name, data in original.items():
                    self.assertEqual((internal / name).read_bytes(), data)

    def test_conda_bundle_rejects_old_openssl_version(self):
        cases = (
            ("OpenSSL 3.5.8 1 Jan 2026", (3, 5, 0, 8, 0)),
            ("OpenSSL 3.0.16 11 Feb 2025", (3, 0, 0, 16, 0)),
        )
        for version, version_info in cases:
            with self.subTest(version=version):
                bundle, _ = self.conda_bundle()
                self.patch_windows_x64_cli(
                    ["install", "--download", "--bundle", str(bundle)]
                )
                with (
                    patch.object(
                        openssl,
                        "verified_source",
                        side_effect=AssertionError("unexpected download"),
                    ),
                    patch.object(
                        openssl,
                        "probe_conda_bundle",
                        return_value=(version, version_info),
                    ),
                    redirect_stderr(io.StringIO()) as err,
                    self.assertRaises(SystemExit) as failure,
                ):
                    openssl.main()
                self.assertNotEqual(failure.exception.code, 0)
                message = err.getvalue()
                self.assertIn("too old", message)
                self.assertIn(">= 3.5.9", message)
                self.assertIn('conda install "openssl>=3.5.9"', message)

    def test_conda_bundle_validation_errors(self):
        with self.subTest(case="missing libssl-3-x64.dll"):
            bundle, _ = self.conda_bundle()
            (bundle / "_internal" / "libssl-3-x64.dll").unlink()
            with self.assertRaisesRegex(ValueError, "libssl-3-x64\\.dll"):
                openssl.install_bundle(bundle)

        with self.subTest(case="missing _hashlib.pyd"):
            bundle, _ = self.conda_bundle()
            (bundle / "_internal" / "_hashlib.pyd").unlink()
            with self.assertRaisesRegex(ValueError, "_hashlib\\.pyd"):
                openssl.install_bundle(bundle)

        with self.subTest(case="non-x64 dll"):
            bundle, _ = self.conda_bundle()
            internal = bundle / "_internal"

            def wrong_arch(path):
                if path.name == "libcrypto-3-x64.dll":
                    return 0x014C
                return 0x8664

            with (
                patch.object(openssl, "pe_machine", side_effect=wrong_arch),
                self.assertRaisesRegex(ValueError, "Expected x64 OpenSSL DLL"),
            ):
                openssl.verify_conda_bundle(internal)

    def test_probe_conda_bundle_behavior_and_error_handling(self):
        compile(openssl.CONDA_BUNDLE_PROBE, "<probe>", "exec")
        internal = self.root / "internal"
        internal.mkdir()

        payload = json.dumps(
            {
                "version": "OpenSSL 3.5.9 1 Apr 2026",
                "version_info": [3, 5, 0, 9, 0],
            }
        )
        ok = subprocess.CompletedProcess(
            args=[], returncode=0, stdout=payload, stderr=""
        )
        with patch.object(openssl.subprocess, "run", return_value=ok) as run_mock:
            version, version_info = openssl.probe_conda_bundle(internal)
        self.assertEqual(version, "OpenSSL 3.5.9 1 Apr 2026")
        self.assertEqual(version_info, (3, 5, 0, 9, 0))
        run_mock.assert_called_once()
        cmd = run_mock.call_args.args[0]
        self.assertEqual(
            cmd,
            [
                sys.executable,
                "-I",
                "-S",
                "-X",
                "utf8",
                "-c",
                openssl.CONDA_BUNDLE_PROBE,
                str(internal),
            ],
        )
        self.assertEqual(run_mock.call_args.kwargs["timeout"], 30)

        failed = subprocess.CompletedProcess(
            args=[], returncode=1, stdout="", stderr="dll load failed"
        )
        with (
            patch.object(openssl.subprocess, "run", return_value=failed),
            self.assertRaisesRegex(ValueError, "dll load failed"),
        ):
            openssl.probe_conda_bundle(internal)

        with (
            patch.object(
                openssl.subprocess,
                "run",
                side_effect=subprocess.TimeoutExpired(cmd="probe", timeout=30),
            ),
            self.assertRaisesRegex(ValueError, "Timed out"),
        ):
            openssl.probe_conda_bundle(internal)

        for bad_stdout in (
            "not json",
            json.dumps(["wrong", "type"]),
            json.dumps({"version": "OpenSSL 3.5.9", "version_info": [3, 5, 0]}),
        ):
            with self.subTest(bad_stdout=bad_stdout):
                bad = subprocess.CompletedProcess(
                    args=[], returncode=0, stdout=bad_stdout, stderr=""
                )
                with (
                    patch.object(openssl.subprocess, "run", return_value=bad),
                    self.assertRaises(ValueError),
                ):
                    openssl.probe_conda_bundle(internal)

    def test_conda_venv_verifies_version_without_writing_pth_hook(self):
        venv, site = self.venv()
        conda_bin = Path(sys.base_prefix) / "Library" / "bin"
        conda_bin.mkdir(parents=True)
        for name in ("libcrypto-3-x64.dll", "libssl-3-x64.dll"):
            (conda_bin / name).write_bytes(b"conda dll")

        with self.subTest(case="version >= 3.5.9"):
            self.patch_windows_x64_cli(["install", "--download", "--venv", str(venv)])
            with (
                patch.object(
                    openssl,
                    "verified_source",
                    side_effect=AssertionError("unexpected download"),
                ),
                patch.object(
                    openssl.ssl,
                    "OPENSSL_VERSION",
                    "OpenSSL 3.5.9 1 Apr 2026",
                ),
                patch.object(openssl.ssl, "OPENSSL_VERSION_INFO", (3, 5, 0, 9, 0)),
                redirect_stdout(io.StringIO()) as out,
            ):
                openssl.main()
            self.assertIn("OpenSSL 3.5.9 1 Apr 2026", out.getvalue())
            self.assertIn("Conda", out.getvalue())
            self.assertEqual(list(site.iterdir()), [])

        with self.subTest(case="version < 3.5.9"):
            self.patch_windows_x64_cli(["install", "--download", "--venv", str(venv)])
            with (
                patch.object(
                    openssl,
                    "verified_source",
                    side_effect=AssertionError("unexpected download"),
                ),
                patch.object(
                    openssl.ssl,
                    "OPENSSL_VERSION",
                    "OpenSSL 3.0.16 11 Feb 2025",
                ),
                patch.object(openssl.ssl, "OPENSSL_VERSION_INFO", (3, 0, 0, 16, 0)),
                redirect_stderr(io.StringIO()) as err,
                self.assertRaises(SystemExit) as failure,
            ):
                openssl.main()
            self.assertNotEqual(failure.exception.code, 0)
            self.assertIn('conda install "openssl>=3.5.9"', err.getvalue())
            self.assertEqual(list(site.iterdir()), [])
