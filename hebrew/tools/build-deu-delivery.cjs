#!/usr/bin/env node
'use strict';
// 赤版・申命記の配信用ファイル（#693）。#975 で全39書の build-delivery.cjs に統合した。前からの実行の形（--check も）で申命記だけを扱う入口
require('./build-delivery.cjs').main(['--book', 'DEU', ...process.argv.slice(2)]);
