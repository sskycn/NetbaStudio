import {defineConfig} from '@playwright/test';

export default defineConfig({
  testDir:'./tests', testMatch:'**/*.spec.mjs', workers:3, reporter:'line',
  use:{javaScriptEnabled:false, screenshot:'only-on-failure', viewport:{width:1280,height:900}},
  projects:(process.platform==='linux'?['chromium','firefox','webkit']:['chromium','webkit'])
    .map(browserName=>({name:browserName,use:{browserName}}))
});
