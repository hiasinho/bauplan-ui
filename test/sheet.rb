require_relative "../lib/timbre_ui"
require_relative "../studio/primitives"
require "base64"
File.write("build/sheet.html", <<~HTML)
<!doctype html><html lang="en"><title>Control specimens</title>
<meta charset="utf-8"><style>#{File.read('assets/timbre.css')}
@font-face{font-family:Inter;src:url(data:font/woff2;base64,#{Base64.strict_encode64(File.binread('studio/inter.woff2'))})}
body{margin:0}.tmb{background:var(--paper);padding:24px}.row{display:flex;align-items:center;gap:15px;flex-wrap:wrap;margin-block:16px}.tmb-field{align-self:flex-start;flex:1}
</style><main>#{%w[light dark].map { |theme| %(<div class="tmb" data-theme="#{theme}">#{Studio.primitives.map { |title, items| title == "Fields" ? Timbre.render(ui: :grid, columns: 3, children: items, align: :start) : %(<div class="row">#{items.map { |i| Timbre.render(i) }.join}</div>) }.join}</div>) }.join}</main></html>
HTML
