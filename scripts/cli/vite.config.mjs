// Part of WebSfM, https://github.com/fdahle/websfm
// Copyright (c) 2026 Felix Dahle. SPDX-License-Identifier: MIT

// The app as the command line serves it (websfm.mjs): the app's own build, without a copy
// of public/ (the models and examples are up to 700 MB), which the server reads in place.
import baseConfig from '../../vite.config.js'

export default (env) => {
  const cfg = baseConfig(env)
  return {
    ...cfg,
    build: { ...cfg.build, outDir: process.env.WEBSFM_CLI_BUILD, emptyOutDir: true, copyPublicDir: false },
  }
}
