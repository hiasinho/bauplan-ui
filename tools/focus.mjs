// After keyboard navigation has settled, sample focus in the main document.
// A Locator optionally scopes the check to its subtree. No scrolling or refocusing.
// Hit testing isn't a paint or focus-ring audit: pointer-transparent overlays,
// opacity, shadow internals and frame contents need separate checks.
export function checkFocus(page) {
  return page.evaluate(scope => {
    const active = document.activeElement;
    if (!active || active === document.body || active === document.documentElement) {
      return {ok: false, reason: 'missing'};
    }
    const describe = el => el && el.localName + (el.id ? `#${el.id}` : '');
    const target = describe(active);
    if (scope && !scope.contains(active)) return {ok: false, reason: 'outside-scope', target};

    // A wrapped link's bounding-box center can be whitespace. Try each line,
    // but never move a control's center to its remaining visible sliver.
    let failure;
    for (const {x, y, width, height} of active.getClientRects()) {
      if (!width || !height) continue;
      const center = {x: x + width / 2, y: y + height / 2};
      const box = {target, rect: {x, y, width, height}, center};
      if (center.x < 0 || center.x >= innerWidth || center.y < 0 || center.y >= innerHeight) {
        failure ??= {ok: false, reason: 'clipped', ...box};
        continue;
      }
      const hit = document.elementFromPoint(center.x, center.y);
      const toggleLabel = active.matches('input[type=checkbox],input[type=radio]') &&
        hit?.closest('label, a, button, input, select, textarea')?.control === active;
      const ok = active.contains(hit) || toggleLabel;
      const result = {ok, reason: ok ? null : 'obscured', ...box, hit: describe(hit)};
      if (ok) return result;
      failure = result;
    }
    return failure ?? {ok: false, reason: 'clipped', target};
  });
}
