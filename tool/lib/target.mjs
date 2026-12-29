import { loadConfig, ConfigError } from './config.mjs';

let cached = null;
export function getTarget() {
  if (cached) return cached;
  const dir = process.env.RDEA_TARGET;
  if (!dir) throw new ConfigError(['RDEA_TARGET 환경변수가 없습니다. 이 모듈은 `rdea` CLI(또는 RDEA_TARGET=<대상 폴더>)로 실행해야 합니다.'], null);
  cached = loadConfig(dir, { overlay: process.env.RDEA_OVERLAY || null });
  return cached;
}
