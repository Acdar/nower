import { darkTheme, lightTheme } from 'naive-ui'
import { corner } from './corner'

const transparentBorder = '1px solid transparent'

const sharedCommon = {
  borderRadius: '8px',
  borderRadiusSmall: '6px',
  fontWeightStrong: '600',
  // 明暗两套色板的大投影相同，只在这里写一次
  boxShadow3:
    '0 6px 16px -9px rgba(0, 0, 0, .08), 0 9px 28px 0 rgba(0, 0, 0, .05), 0 12px 48px 16px rgba(0, 0, 0, .03)'
}

function createMowerTheme(palette) {
  // shadcn `outline` 变体的默认按钮：给普通（无 type）按钮 1px 可见边框，
  // 让它不再是无边框的浅灰平铺块。primary 系列保留透明边框（实心绿不要边）。
  const defaultBorder = `1px solid ${palette.border}`
  return {
    common: {
      ...sharedCommon,
      textColorBase: palette.textBase,
      textColor1: palette.text1,
      textColor2: palette.text2,
      textColor3: palette.text3,
      primaryColor: palette.primary,
      primaryColorHover: palette.primaryHover,
      primaryColorPressed: palette.primaryPressed,
      primaryColorSuppl: palette.primarySuppl,
      successColor: palette.success,
      successColorHover: palette.successHover,
      successColorPressed: palette.successPressed,
      successColorSuppl: palette.successSuppl,
      warningColor: palette.warning,
      warningColorHover: palette.warningHover,
      warningColorPressed: palette.warningPressed,
      warningColorSuppl: palette.warningSuppl,
      errorColor: palette.error,
      errorColorHover: palette.errorHover,
      errorColorPressed: palette.errorPressed,
      errorColorSuppl: palette.errorSuppl,
      infoColor: palette.info,
      infoColorHover: palette.infoHover,
      infoColorPressed: palette.infoPressed,
      infoColorSuppl: palette.infoSuppl,
      bodyColor: palette.page,
      cardColor: palette.surface,
      modalColor: palette.surfaceRaised,
      popoverColor: palette.popover,
      inputColor: palette.input,
      actionColor: palette.control,
      hoverColor: palette.controlHover,
      pressedColor: palette.controlPressed,
      borderColor: palette.border,
      dividerColor: palette.divider,
      tableColor: palette.surface,
      tableColorHover: palette.tableHover,
      tableHeaderColor: palette.tableHeader,
      tableColorStriped: palette.tableStriped,
      tabColor: palette.tab,
      boxShadow1: palette.shadowSmall,
      boxShadow2: palette.shadowMedium
    },
    Layout: {
      color: palette.page,
      colorEmbedded: palette.control,
      headerColor: palette.surface,
      siderColor: palette.sider,
      footerColor: palette.surface,
      headerBorderColor: 'transparent',
      siderBorderColor: palette.siderBorder,
      footerBorderColor: 'transparent'
    },
    Button: {
      borderRadiusTiny: corner(4),
      borderRadiusSmall: corner(6),
      borderRadiusMedium: corner(8),
      borderRadiusLarge: corner(10),
      border: defaultBorder,
      borderFocus: defaultBorder,
      borderHover: defaultBorder,
      borderPressed: defaultBorder,
      borderDisabled: defaultBorder,
      color: palette.control,
      colorFocus: palette.controlHover,
      colorHover: palette.controlHover,
      colorPressed: palette.controlPressed,
      borderPrimary: transparentBorder,
      borderFocusPrimary: transparentBorder,
      borderHoverPrimary: transparentBorder,
      borderPressedPrimary: transparentBorder,
      colorPrimary: palette.accent,
      colorFocusPrimary: palette.accentHover,
      colorHoverPrimary: palette.accentHover,
      colorPressedPrimary: palette.accentPressed,
      rippleColorPrimary: palette.accentPressed,
      textColorPrimary: palette.accentText,
      textColorFocusPrimary: palette.accentText,
      textColorHoverPrimary: palette.accentText,
      textColorPressedPrimary: palette.accentText
    },
    Card: {
      color: palette.cardBlock,
      colorEmbedded: palette.control,
      actionColor: palette.control,
      borderColor: 'transparent',
      borderRadius: corner(16),
      closeBorderRadius: '6px',
      boxShadow: 'none'
    },
    Dialog: {
      border: transparentBorder,
      borderRadius: corner(16),
      closeBorderRadius: '6px',
      color: palette.surfaceRaised
    },
    Modal: {
      boxShadow: sharedCommon.boxShadow3
    },
    Drawer: {
      borderRadius: corner(16),
      closeBorderRadius: '6px',
      boxShadow: sharedCommon.boxShadow3
    },
    Input: {
      border: transparentBorder,
      borderDisabled: transparentBorder,
      borderFocus: transparentBorder,
      borderHover: transparentBorder,
      borderRadius: corner(8),
      boxShadowFocus: palette.focusShadow,
      color: palette.control,
      colorDisabled: palette.controlDisabled,
      colorFocus: palette.controlFocus,
      caretColor: palette.primary
    },
    Checkbox: {
      // 复选框填充是近乎白色的控件色，和卡片几乎没有对比，只有一档最轻的可见描边
      // （与普通按钮同一档）才立得住边界。五个状态给同一圈描边：naive-ui 的悬停规则
      // 取的是 borderChecked，勾选态若留透明描边，鼠标移上去描边会突然消失。
      border: defaultBorder,
      borderChecked: defaultBorder,
      borderDisabled: defaultBorder,
      borderDisabledChecked: defaultBorder,
      borderFocus: defaultBorder,
      boxShadowFocus: palette.focusShadow,
      borderRadius: '3px',
      color: palette.control,
      colorChecked: palette.accent,
      colorDisabled: palette.controlDisabled,
      colorDisabledChecked: palette.controlDisabled,
      checkMarkColor: palette.accentText
    },
    Radio: {
      buttonBorderRadius: corner(6),
      color: palette.control,
      colorActive: palette.accent,
      dotColorActive: palette.accentText,
      boxShadow: `inset 0 0 0 1px ${palette.border}`,
      boxShadowHover: `inset 0 0 0 1px ${palette.primary}`,
      boxShadowActive: 'none',
      boxShadowFocus: palette.focusShadow
    },
    Switch: {
      railBorderRadiusSmall: '9px',
      railBorderRadiusMedium: '11px',
      railBorderRadiusLarge: '13px',
      buttonBorderRadiusSmall: '7px',
      buttonBorderRadiusMedium: '9px',
      buttonBorderRadiusLarge: '11px',
      railColor: palette.switchRail,
      railColorActive: palette.accent,
      buttonColor: palette.switchButton,
      buttonBoxShadow: 'none',
      boxShadowFocus: palette.focusShadow,
      textColor: palette.accentText
    },
    Select: {
      menuBoxShadow: palette.shadowMedium,
      peers: {
        InternalSelectMenu: {
          borderRadius: corner(12),
          color: palette.popover,
          optionColorPending: palette.controlHover,
          optionColorActive: 'transparent',
          optionColorActivePending: palette.controlHover
        }
      }
    },
    AutoComplete: {
      menuBoxShadow: palette.shadowMedium
    },
    Tag: {
      border: transparentBorder,
      borderPrimary: transparentBorder,
      borderSuccess: transparentBorder,
      borderWarning: transparentBorder,
      borderError: transparentBorder,
      borderInfo: transparentBorder,
      borderRadius: '3px',
      closeBorderRadius: '3px',
      color: palette.control,
      colorBordered: palette.control,
      colorPrimary: palette.primaryBlock,
      colorBorderedPrimary: palette.primaryBlock,
      colorSuccess: palette.successBlock,
      colorBorderedSuccess: palette.successBlock,
      colorWarning: palette.warningBlock,
      colorBorderedWarning: palette.warningBlock,
      colorError: palette.errorBlock,
      colorBorderedError: palette.errorBlock,
      colorInfo: palette.infoBlock,
      colorBorderedInfo: palette.infoBlock,
      textColorPrimary: palette.primaryText,
      textColorSuccess: palette.successText,
      textColorWarning: palette.warningText,
      textColorError: palette.errorText,
      textColorInfo: palette.infoText
    },
    Popover: {
      color: palette.popover,
      borderRadius: corner(16),
      boxShadow: palette.shadowMedium
    },
    Dropdown: {
      borderRadius: corner(12),
      color: palette.popover,
      dividerColor: palette.divider
    },
    // 提示与应用自己的悬停提示（HoverTips）同一外观：黑底、圆角、紧凑内边距，不画箭头（见 mower.css）。
    Tooltip: {
      borderRadius: corner(8),
      boxShadow: palette.tooltipShadow,
      color: palette.tooltip,
      textColor: palette.tooltipText,
      padding: '6px 10px',
      peers: {
        Popover: {
          borderRadius: corner(8),
          boxShadow: palette.tooltipShadow,
          color: palette.tooltip,
          textColor: palette.tooltipText,
          fontSize: '13px',
          padding: '6px 10px',
          spaceArrow: '6px'
        }
      }
    },
    Message: {
      borderRadius: corner(8),
      closeBorderRadius: '5px',
      boxShadow: palette.shadowMedium,
      boxShadowInfo: palette.shadowMedium,
      boxShadowSuccess: palette.shadowMedium,
      boxShadowWarning: palette.shadowMedium,
      boxShadowError: palette.shadowMedium,
      boxShadowLoading: palette.shadowMedium
    },
    Notification: {
      borderRadius: corner(14),
      closeBorderRadius: '5px',
      boxShadow: palette.shadowMedium
    },
    Alert: {
      border: transparentBorder,
      borderInfo: transparentBorder,
      borderSuccess: transparentBorder,
      borderWarning: transparentBorder,
      borderError: transparentBorder,
      borderRadius: corner(8),
      closeBorderRadius: '5px',
      color: palette.control,
      colorInfo: palette.alertInfoBlock,
      colorSuccess: palette.alertSuccessBlock,
      colorWarning: palette.alertWarningBlock,
      colorError: palette.alertErrorBlock,
      iconColorInfo: palette.alertInfoIcon,
      iconColorSuccess: palette.alertSuccessIcon,
      iconColorWarning: palette.alertWarningIcon,
      iconColorError: palette.alertErrorIcon
    },
    Divider: {
      color: palette.divider
    },
    Collapse: {
      dividerColor: 'transparent',
      titleFontWeight: '600'
    },
    DataTable: {
      borderRadius: corner(10),
      borderColor: palette.divider,
      thColor: palette.tableHeader,
      thColorHover: palette.tableHeader,
      tdColor: palette.surface,
      tdColorHover: palette.tableHover,
      tdColorStriped: palette.tableStriped,
      thColorModal: palette.tableHeader,
      tdColorModal: palette.surfaceRaised,
      tdColorHoverModal: palette.tableHover
    },
    DatePicker: {
      itemBorderRadius: '4px',
      scrollItemBorderRadius: '4px',
      panelBorderRadius: corner(10),
      panelBoxShadow: palette.shadowMedium,
      panelColor: palette.surfaceRaised,
      panelHeaderDividerColor: palette.divider,
      calendarDaysDividerColor: palette.divider,
      calendarDividerColor: palette.divider,
      panelActionDividerColor: palette.divider
    },
    List: {
      borderRadius: corner(10),
      borderColor: palette.divider,
      color: palette.surface,
      colorHover: palette.controlHover
    },
    Slider: {
      /* 亮色下白色 thumb 会融进白色轨道/背景，给一圈极淡描边+柔和投影分离轮廓（不改颜色） */
      handleBoxShadow: '0 0 0 1px rgba(0, 0, 0, 0.12), 0 1px 3px rgba(0, 0, 0, 0.14)',
      handleBoxShadowFocus: palette.focusShadow,
      indicatorBorderRadius: '6px',
      indicatorBoxShadow: palette.shadowSmall
    },
    Table: {
      borderRadius: corner(10),
      borderColor: palette.divider,
      thColor: palette.tableHeader,
      tdColor: palette.surface,
      tdColorStriped: palette.tableStriped
    },
    Tabs: {
      tabBorderRadius: corner(8),
      closeBorderRadius: '4px',
      tabColor: palette.control,
      tabColorSegment: palette.surfaceRaised,
      colorSegment: palette.controlPressed
    },
    TimePicker: {
      itemBorderRadius: '4px',
      borderRadius: corner(10),
      panelBoxShadow: palette.shadowMedium,
      panelColor: palette.surfaceRaised,
      panelDividerColor: palette.divider
    },
    Upload: {
      borderRadius: corner(8),
      draggerColor: palette.control,
      draggerBorder: transparentBorder,
      draggerBorderHover: transparentBorder,
      itemColorHover: palette.controlHover
    }
  }
}

export const mowerLightThemeOverrides = createMowerTheme({
  textBase: '#2e2b27',
  text1: '#2e2b27',
  text2: '#4c4741',
  text3: '#756f66',
  primary: '#8b2942',
  primaryHover: '#a13652',
  primaryPressed: '#6e1f34',
  primarySuppl: '#a13652',
  accent: '#8b2942',
  accentHover: '#a13652',
  accentPressed: '#6e1f34',
  accentText: '#ffffff',
  success: '#2e7d5b',
  successHover: '#3f916d',
  successPressed: '#216346',
  successSuppl: '#3f916d',
  warning: '#c47222',
  warningHover: '#d68534',
  warningPressed: '#a35b14',
  warningSuppl: '#d68534',
  error: '#c93850',
  errorHover: '#d94e65',
  errorPressed: '#a8283e',
  errorSuppl: '#d94e65',
  info: '#4c73a8',
  infoHover: '#6088bd',
  infoPressed: '#3a5d8c',
  infoSuppl: '#6088bd',
  page: '#fbf9f5',
  surface: '#fdfcfa',
  surfaceRaised: '#ffffff',
  popover: '#ffffff',
  tooltip: 'rgba(46, 43, 39, 0.92)',
  tooltipText: '#fbf9f5',
  tooltipShadow: '0 2px 6px rgba(46, 43, 39, 0.14), 0 8px 20px rgba(46, 43, 39, 0.12)',
  input: '#f5f2ec',
  sider: '#f4f1eb',
  siderBorder: 'transparent',
  cardBlock: '#fdfcfa',
  control: '#f5f2ec',
  controlHover: '#eeeae2',
  controlPressed: '#e6e1d7',
  controlFocus: '#f5f2ec',
  controlDisabled: '#f5f2ec',
  border: '#e5e0d7',
  divider: '#eeeae2',
  tableHeader: '#f5f2ec',
  tableStriped: '#f9f7f3',
  tableHover: '#f1ede5',
  tab: '#f1ede5',
  primaryBlock: 'rgba(139, 41, 66, 0.12)',
  primaryText: '#6e1f34',
  successBlock: 'rgba(46, 125, 91, 0.13)',
  successText: '#216346',
  warningBlock: 'rgba(196, 114, 34, 0.14)',
  warningText: '#a35b14',
  errorBlock: 'rgba(201, 56, 80, 0.12)',
  errorText: '#a8283e',
  infoBlock: 'rgba(76, 115, 168, 0.13)',
  infoText: '#3a5d8c',
  alertInfoBlock: 'rgba(235, 242, 250, 1)',
  alertSuccessBlock: 'rgba(234, 245, 240, 1)',
  alertWarningBlock: 'rgba(251, 242, 229, 1)',
  alertErrorBlock: 'rgba(251, 235, 238, 1)',
  alertInfoIcon: '#4c73a8',
  alertSuccessIcon: '#2e7d5b',
  alertWarningIcon: '#c47222',
  alertErrorIcon: '#c93850',
  focusShadow: '0 0 0 2px rgba(139, 41, 66, 0.24)',
  switchShadow: '0 1px 3px rgba(46, 43, 39, 0.14)',
  switchRail: '#e5e0d7',
  switchButton: '#ffffff',
  shadowSmall:
    '0 1px 2px -2px rgba(46, 43, 39, .10), 0 3px 6px 0 rgba(46, 43, 39, .07), 0 5px 12px 4px rgba(46, 43, 39, .05)',
  shadowMedium:
    '0 3px 6px -4px rgba(46, 43, 39, .14), 0 6px 16px 0 rgba(46, 43, 39, .09), 0 9px 28px 8px rgba(46, 43, 39, .06)'
})

export const mowerDarkThemeOverrides = createMowerTheme({
  textBase: '#eceff4',
  text1: '#eceff4',
  text2: '#d8dee9',
  text3: '#949cb0',
  primary: '#81a1c1',
  primaryHover: '#94b2cf',
  primaryPressed: '#7596b8',
  primarySuppl: '#5e81ac',
  accent: '#81a1c1',
  accentHover: '#94b2cf',
  accentPressed: '#7596b8',
  accentText: '#272935',
  success: '#a3be8c',
  successHover: '#b5cca1',
  successPressed: '#8fa978',
  successSuppl: '#6d8a56',
  warning: '#ebcb8b',
  warningHover: '#f0d7a3',
  warningPressed: '#d8b774',
  warningSuppl: '#d08770',
  error: '#d07079',
  errorHover: '#dc848c',
  errorPressed: '#bf616a',
  errorSuppl: '#bf616a',
  info: '#81a1c1',
  infoHover: '#88c0d0',
  infoPressed: '#5e81ac',
  infoSuppl: '#5e81ac',
  page: '#2b2e3b',
  surface: '#363b4c',
  surfaceRaised: '#404659',
  popover: '#404659',
  tooltip: '#4a5268',
  tooltipText: '#eceff4',
  tooltipShadow: '0 0 0 1px rgba(216, 222, 233, 0.12), 0 8px 20px rgba(18, 20, 28, 0.45)',
  input: 'rgba(236, 239, 244, 0.08)',
  sider: '#252834',
  siderBorder: 'rgba(216, 222, 233, 0.08)',
  cardBlock: '#363b4c',
  control: 'rgba(236, 239, 244, 0.07)',
  controlHover: 'rgba(236, 239, 244, 0.11)',
  controlPressed: 'rgba(236, 239, 244, 0.05)',
  controlFocus: 'rgba(236, 239, 244, 0.12)',
  controlDisabled: 'rgba(236, 239, 244, 0.05)',
  border: 'rgba(216, 222, 233, 0.2)',
  divider: 'rgba(216, 222, 233, 0.1)',
  tableHeader: '#404659',
  tableStriped: '#3b4052',
  tableHover: '#43495e',
  tab: 'rgba(37, 40, 52, 0.55)',
  primaryBlock: 'rgba(129, 161, 193, 0.16)',
  primaryText: '#81a1c1',
  successBlock: 'rgba(163, 190, 140, 0.16)',
  successText: '#a3be8c',
  warningBlock: 'rgba(235, 203, 139, 0.16)',
  warningText: '#ebcb8b',
  errorBlock: 'rgba(208, 112, 121, 0.18)',
  errorText: '#e28c96',
  infoBlock: 'rgba(129, 161, 193, 0.18)',
  infoText: '#88c0d0',
  alertInfoBlock: 'rgba(94, 129, 172, 0.25)',
  alertSuccessBlock: 'rgba(163, 190, 140, 0.22)',
  alertWarningBlock: 'rgba(208, 135, 112, 0.24)',
  alertErrorBlock: 'rgba(191, 97, 106, 0.26)',
  alertInfoIcon: '#88c0d0',
  alertSuccessIcon: '#a3be8c',
  alertWarningIcon: '#ebcb8b',
  alertErrorIcon: '#e28c96',
  focusShadow: '0 0 0 2px rgba(129, 161, 193, 0.28)',
  switchShadow: '0 1px 3px rgba(0, 0, 0, 0.28)',
  switchRail: 'rgba(216, 222, 233, 0.22)',
  switchButton: '#363b4c',
  shadowSmall:
    '0 1px 2px -2px rgba(18, 20, 28, .32), 0 3px 6px 0 rgba(18, 20, 28, .24), 0 5px 12px 4px rgba(18, 20, 28, .16)',
  shadowMedium:
    '0 3px 6px -4px rgba(18, 20, 28, .32), 0 6px 12px 0 rgba(18, 20, 28, .22), 0 9px 18px 8px rgba(18, 20, 28, .14)'
})

function createMowerCssVariables(theme, defaults) {
  return {
    '--mower-text': theme.common.textColorBase ?? defaults.textColorBase,
    '--mower-text-secondary': theme.common.textColor2 ?? defaults.textColor2,
    '--mower-text-muted': theme.common.textColor3 ?? defaults.textColor3,
    '--mower-border': theme.common.borderColor,
    '--mower-page': theme.common.bodyColor,
    '--mower-surface': theme.common.cardColor,
    '--mower-surface-raised': theme.common.modalColor,
    '--mower-panel-radius': theme.Card.borderRadius,
    '--mower-sidebar-surface': theme.Layout.siderColor,
    '--mower-shadow-surface': 'none',
    '--mower-shadow-control': 'none',
    '--mower-control-surface': theme.common.actionColor,
    '--mower-control-hover': theme.common.hoverColor,
    '--mower-divider': theme.common.dividerColor,
    '--mower-primary': theme.common.primaryColor,
    '--mower-primary-hover': theme.common.primaryColorHover,
    '--mower-primary-contrast': theme.Button.textColorPrimary,
    '--mower-primary-block': theme.Tag.colorPrimary,
    '--mower-primary-text': theme.Tag.textColorPrimary,
    '--mower-success': theme.common.successColor,
    '--mower-success-block': theme.Tag.colorSuccess,
    '--mower-success-text': theme.Tag.textColorSuccess,
    '--mower-warning': theme.common.warningColor,
    '--mower-warning-block': theme.Tag.colorWarning,
    '--mower-warning-text': theme.Tag.textColorWarning,
    '--mower-error': theme.common.errorColor,
    '--mower-error-block': theme.Tag.colorError,
    '--mower-error-text': theme.Tag.textColorError,
    '--mower-info': theme.common.infoColor,
    '--mower-info-block': theme.Tag.colorInfo,
    '--mower-info-text': theme.Tag.textColorInfo,
    '--mower-tooltip': theme.Tooltip.color,
    '--mower-tooltip-text': theme.Tooltip.textColor,
    '--mower-tooltip-shadow': theme.Tooltip.boxShadow
  }
}

export const mowerLightCssVariables = createMowerCssVariables(
  mowerLightThemeOverrides,
  lightTheme.common
)
export const mowerDarkCssVariables = createMowerCssVariables(
  mowerDarkThemeOverrides,
  darkTheme.common
)
