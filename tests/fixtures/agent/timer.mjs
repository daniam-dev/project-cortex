export const intervalSeconds = 30;

export function pollTick(workers, request) {
  for (let worker = 0; worker < workers; worker++) request();
}
