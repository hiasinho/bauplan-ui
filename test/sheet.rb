require_relative "../lib/bauplan_ui"
require_relative "../studio/primitives"
require "base64"
File.write("build/sheet.html", <<~HTML)
<!doctype html><html lang="en"><title>Control specimens</title>
<meta charset="utf-8"><style>#{File.read('assets/bauplan-ui.css')}
@font-face{font-family:Inter;src:url(data:font/woff2;base64,#{Base64.strict_encode64(File.binread('studio/inter.woff2'))})}
body{margin:0}.bpu{background:var(--paper);padding:24px}.row{display:flex;align-items:center;gap:15px;flex-wrap:wrap;margin-block:16px}.bpu-field{align-self:flex-start;flex:1}
</style><main>#{%w[light dark].map { |theme| %(<div class="bpu" data-theme="#{theme}">#{Studio.primitives.map { |title, items| title == "Fields" ? BauplanUI.render(ui: :grid, columns: 3, children: items, align: :start) : %(<div class="row">#{items.map { |i| BauplanUI.render(i) }.join}</div>) }.join}</div>) }.join}</main></html>
HTML
