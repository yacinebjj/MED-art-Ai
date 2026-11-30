/**
 * Page translators (Chrome's built-in Google Translate, Edge, Safari's "Translate") rewrite the page under React:
 * every text node is replaced by <font><font>translation</font></font>. The next time React removes or inserts a
 * node next to one of them (picking a Faculté, a Spécialité or an Année in Paramètres was enough), the DOM throws
 * NotFoundError ("The node to be removed is not a child of this node") and the page falls into its error screen,
 * "Cette page n'a pas pu s'afficher" — reported by a student on Windows Chrome with the page translated.
 *
 * Installed before React (app/layout.tsx, beforeInteractive): when the node React targets is no longer where React
 * left it, removeChild removes it from where it actually is (or does nothing if it is already gone) and insertBefore
 * inserts before the nearest ancestor that is still a child (or appends), instead of throwing. Translation keeps
 * working; at worst a translated label is briefly stale. Form controls whose text must match their value opt out
 * of translation (translate="no", components/ui/Select.tsx).
 *
 * Plain ES5 on purpose: it runs as an inline script, untranspiled, on every browser the app supports.
 */
export const TRANSLATION_GUARD_SCRIPT = `(function () {
  if (typeof Node !== "function" || !Node.prototype || Node.prototype.__medartTranslationGuard) return;
  var proto = Node.prototype;
  var removeChild = proto.removeChild;
  var insertBefore = proto.insertBefore;
  proto.removeChild = function (child) {
    if (child && child.parentNode !== this) {
      if (child.parentNode) return removeChild.call(child.parentNode, child);
      return child;
    }
    return removeChild.call(this, child);
  };
  proto.insertBefore = function (node, reference) {
    if (reference && reference.parentNode !== this) {
      var anchor = reference;
      while (anchor && anchor.parentNode !== this) anchor = anchor.parentNode;
      return insertBefore.call(this, node, anchor || null);
    }
    return insertBefore.call(this, node, reference);
  };
  proto.__medartTranslationGuard = true;
})();`;
