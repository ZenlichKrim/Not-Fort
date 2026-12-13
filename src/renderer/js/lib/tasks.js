/**
 * Tiny task-list helpers used by the editor menu and export.
 */

/** Count done/total task items in a Tiptap JSON doc. */
export function taskProgress(docJson) {
  let done = 0;
  let total = 0;
  const walk = (node) => {
    if (!node) return;
    if (node.type === 'taskItem') {
      total++;
      if (node.attrs?.checked) done++;
    }
    (node.content || []).forEach(walk);
  };
  walk(docJson);
  return { done, total };
}

export function checkboxDone() {
  return new Date().toISOString();
}
