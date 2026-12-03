<script setup>
import EmailSettings from '@/components/Email.vue'
import ServerJang from '@/components/ServerJang.vue'

// 通知：不在电脑前时用邮件或 Server酱了解 Mower 的运行情况。
</script>

<template>
  <div class="settings-stack">
    <EmailSettings />
    <div id="serverjang"><ServerJang /></div>
  </div>
</template>
