export function pumpStatus(status) {
  return status.alarm ? 'fault' : status.running ? 'on' : 'off';
}
