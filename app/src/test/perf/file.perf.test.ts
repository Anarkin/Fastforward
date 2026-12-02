import { brand } from '../../lib/shared/brand';
import { framesOfFile } from './fileFrames';

for (const wordWrap of [false, true]) {
  framesOfFile(
    process.env[`${brand.envPrefix}PERF_FILE`],
    wordWrap,
    'the file asked for',
  );
}
