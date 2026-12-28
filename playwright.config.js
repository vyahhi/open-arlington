import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'arlington/tests/e2e',timeout:120000,workers:1,expect:{timeout:20000},
  use:{baseURL:'http://127.0.0.1:5182',trace:'retain-on-failure',launchOptions:process.platform==='darwin'?{channel:'chrome',args:['--use-angle=metal']}:{},},
  webServer:{command:'python3 -m http.server 5182 --bind 127.0.0.1 --directory dist',url:'http://127.0.0.1:5182',reuseExistingServer:!process.env.CI},
  projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}},{name:'phone',use:{...devices['iPhone 13'],defaultBrowserType:'chromium'}}]});
