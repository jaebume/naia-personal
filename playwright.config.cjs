const port=19421;
module.exports={
 testDir:'./shell/packages/shell/e2e',testMatch:'chat-tools.spec.ts',
 outputDir:'./ui-results',timeout:65000,workers:1,
 use:{baseURL:'http://127.0.0.1:'+port,channel:'chrome',headless:true,screenshot:'only-on-failure',launchOptions:{args:['--mute-audio']}},
 webServer:{cwd:'./shell/packages/shell',command:'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port '+port+' --strictPort',url:'http://127.0.0.1:'+port,timeout:40000}
};
