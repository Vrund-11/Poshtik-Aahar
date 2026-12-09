module.exports = {
  apps: [
    {
      name: 'foodmart-api',
      script: 'backend/dist/index.js',
      // Single fork instance avoids PM2 cluster Redis split-brain on free-tier 1-2 OCPU VMs.
      // Only scale instances > 1 when a dedicated Redis instance is guaranteed available.
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '512M',
      env: {
        NODE_ENV: 'production',
        PORT: 5000,
        TRUST_PROXY: 'true',
        ALLOW_MOCK_PAYMENTS: 'false',
      },
    },
    {
      name: 'foodmart-web',
      cwd: './apps/web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000 -H 127.0.0.1',
      instances: 1,
      exec_mode: 'fork',
      max_memory_restart: '768M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
