#!/usr/bin/env node
'use strict';
// 赤版・申命記の配置（#693）。#975 で全39書の upload-delivery.cjs に統合した。前からの実行の形（--check も）で申命記だけを扱う入口
require('./upload-delivery.cjs').main(['--book', 'DEU', ...process.argv.slice(2)]).catch((e) => { console.error(e.message); process.exit(1); });
