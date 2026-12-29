// Hands the player a JSON file (the profiler's and the hitch record's
// "save"): a value is stringified, a string is saved as it is.
export function saveJSON(prefix, value) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = `${prefix}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
