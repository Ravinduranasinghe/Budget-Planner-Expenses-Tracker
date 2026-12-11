// F-185: serve the OCR engine and language data from our own site, so nothing is fetched from a third party at scan time.
import {mkdirSync,copyFileSync} from 'node:fs';
const nm='node_modules',out='public/ocr';
mkdirSync(out,{recursive:true});
for(const [from,to] of [
  ['tesseract.js/dist/worker.min.js','worker.min.js'],
  ['tesseract.js-core/tesseract-core-lstm.wasm.js','tesseract-core-lstm.wasm.js'],
  ['tesseract.js-core/tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz','eng.traineddata.gz'],
  ['@tesseract.js-data/sin/4.0.0_best_int/sin.traineddata.gz','sin.traineddata.gz'],
])copyFileSync(`${nm}/${from}`,`${out}/${to}`);
