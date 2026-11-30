/**
 * Host half of dsh-paste-hub.
 *
 * The preview toolbar's edit flow hands the edit to the composer: the Client
 * quote channel carries the file path, the original span and the edited span,
 * and the agent's own edit tool performs the write after the user reviews.
 * A Host-side command was tried and worked (registration and fs.editText both
 * verified live), but the dynamic Client plugin context exposes no `remote`
 * service — the commands bridge is reachable only by statically composed
 * built-in packages — so the direct-save path has no caller and stays out.
 * The browser half owns everything; the Host side only needs to exist for
 * the Loader row.
 * @returns nothing.
 */
export function apply() {}
