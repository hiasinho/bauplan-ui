(() => {
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const apply = body => { body.dataset.theme = scheme.matches ? 'dark' : 'light'; };
  apply(document.body);
  scheme.addEventListener('change', () => apply(document.body));
  document.addEventListener('turbo:before-render', event => apply(event.detail.newBody));
})();
