<script setup>
import { inject, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { useConfigStore } from '@/stores/config'
import SettingsChoice from '@/components/SettingsChoice.vue'
import SettingsGroup from '@/configuration/kit/SettingsGroup.vue'
import SettingsRow from '@/configuration/kit/SettingsRow.vue'

// Server酱推送通知：与邮件提醒独立配置启用开关、通知等级、SENDKEY 与标题前缀，随时可发测试通知。
const store = useConfigStore()
const axios = inject('axios')

const { server_push_enable, sendKey, server_push_notification_level, server_push_subject } =
  storeToRefs(store)

const test_result = ref('')
const testing = ref(false)
const test_error = ref(false)

async function test_push() {
  if (testing.value) return
  testing.value = true
  test_error.value = false
  test_result.value = '正在发送……'
  try {
    const response = await axios.get(`${import.meta.env.VITE_HTTP_URL}/test-serverJang-push`)
    test_result.value = response.data
    test_error.value = String(response.data).startsWith('发送失败')
  } catch (error) {
    test_error.value = true
    test_result.value =
      error.response?.data?.message || error.message || '发送失败，请检查 SENDKEY 后重试'
  } finally {
    testing.value = false
  }
}

const levels = [
  { label: '全部', value: 'INFO' },
  { label: '警告和错误', value: 'WARNING' },
  { label: '仅错误', value: 'ERROR' }
]
const levelDescriptions = {
  INFO: '基建报告、公招汇总和 MAA 作战掉落汇总，以及所有警告和错误。',
  WARNING: '公招出现稀有标签、月卡即将到期、贸易站漏单等警告，以及所有错误。',
  ERROR: '只在 Mower 启动失败、专精训练安排失败、MAA 调用出错等错误时发送。'
}
</script>

<template>
  <SettingsGroup anchor="serverjang" title="Server酱推送通知" class="serverjang-settings">
    <SettingsRow label="启用 Server酱推送" description="通过 Server酱接收任务汇总和异常提醒。">
      <n-switch v-model:value="server_push_enable" aria-label="启用 Server酱推送" />
    </SettingsRow>
    <SettingsRow
      label="通知等级"
      :description="levelDescriptions[server_push_notification_level] ?? ''"
    >
      <SettingsChoice
        :value="server_push_notification_level"
        :options="levels"
        label="Server酱通知等级"
        @update:value="server_push_notification_level = $event"
      />
    </SettingsRow>
    <SettingsRow label="SENDKEY">
      <template #label>
        <span class="serverjang-field-label">
          SENDKEY
          <help-text label="查看 Server酱 SENDKEY 获取方法">
            什么是 Server酱？参考：
            <n-button text tag="a" href="https://sct.ftqq.com" target="_blank" type="primary">
              https://sct.ftqq.com
            </n-button>
          </help-text>
        </span>
      </template>
      <n-input
        v-model:value="sendKey"
        type="password"
        show-password-on="click"
        placeholder="填写 Server酱推送 key"
        :input-props="{ 'aria-label': 'SENDKEY', autocomplete: 'off', spellcheck: false }"
      />
    </SettingsRow>
    <SettingsRow label="标题前缀" description="写在推送标题开头，用来区分多个 Mower 发出的通知。">
      <n-input
        v-model:value="server_push_subject"
        placeholder="例如 [主号]"
        :input-props="{ 'aria-label': 'Server酱标题前缀' }"
      />
    </SettingsRow>
    <SettingsRow
      label="发送测试通知"
      description="发送一条测试通知，确认 Server酱能够收到消息；没有开启推送时也可以测试。"
    >
      <n-button :loading="testing" :disabled="testing" @click="test_push">发送测试通知</n-button>
      <template v-if="test_result" #extra>
        <p class="settings-output" :class="{ 'settings-output--error': test_error }" role="status">
          {{ test_result }}
        </p>
      </template>
    </SettingsRow>
  </SettingsGroup>
</template>

<style scoped>
.serverjang-settings {
  min-width: 0;
}

.serverjang-field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
</style>
