// Selected rows are the user's, so a live refresh or a saved edit updates the list around them.
// Turbo's own events, and names this app chose: the "stock" form and its "skus[]" boxes.
(() => {
  document.addEventListener('turbo:before-morph-attribute', event => {
    if (event.detail.attributeName === 'checked' && event.target.name === 'skus[]') event.preventDefault();
  });
  document.addEventListener('turbo:submit-end', event => {
    if (event.target.id === 'stock' && event.detail.success) event.target.reset();
  });
})();
