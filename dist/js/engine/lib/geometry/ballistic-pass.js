const BALLISTIC_PASS_THROUGH_KINDS = ["fence", "wire-fence", "railing", "grating"];
export function ballisticPassThrough(record) {
  return record.bulletPassThrough || BALLISTIC_PASS_THROUGH_KINDS.includes(record.kind);
}
