# Build a portable, offline review sheet from npm run visual.
require 'base64'
require 'cgi'
require 'json'
Dir.chdir(File.expand_path('..', __dir__))
contract = JSON.parse(File.read('contract.json'))
components = contract.fetch('components')
version = contract.fetch('version')
def photo(path, alt)
  %(<img src="data:image/png;base64,#{Base64.strict_encode64(File.binread(path))}" alt="#{CGI.escapeHTML(alt)}" loading="lazy">)
end
rows = components.sort.map do |id, spec|
  name = id.tr('_', ' ').capitalize
  slug = id.tr('_', '-')
  html = %(<article data-name="#{slug}"><h2><a href="https://hiasinho.github.io/bauplan-ui/components/#{slug}.html" target="_blank" rel="noopener">#{name} ↗</a></h2><p>#{CGI.escapeHTML(spec.fetch('description'))}</p>)
  html + %(<div class="pair">#{photo("build/visual/light/#{slug}.png", "#{name} desktop")}#{photo("build/touch/#{slug}.png", "#{name} touch phone")}</div></article>)
end
before = ENV['BEFORE']
comparison = if before
  %(<details open><summary>Pagination · before and after</summary><div class="compare"><figure><figcaption>Before · v1.0</figcaption>#{photo(before, 'Overlapping controls')}</figure><figure><figcaption>After · v#{version}</figcaption>#{photo(ENV.fetch('AFTER'), 'Responsive pagination')}</figure></div></details>)
end
matrix = if ENV['ENGINES_REPORT']
  report = JSON.parse(File.read('build/engines/report.json'))
  shots = report.fetch('engines').flat_map { |entry| entry.fetch('screenshots') }
  shots.group_by { |file| File.basename(file, '.png') }.map do |example, paths|
    figures = paths.map do |path|
      engine = path.split('/').first.capitalize
      %(<figure><figcaption>#{engine}</figcaption>#{photo("build/engines/#{path}", "#{engine} #{example}")}</figure>)
    end
    %(<details><summary>#{CGI.escapeHTML(example.tr('-', ' ').capitalize)} · #{paths.size} engines</summary><div class="compare engines">#{figures.join}</div></details>)
  end.join
end
File.write('build/visual.html', <<~HTML)
  <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>BauplanUI visual review</title><style>
    *{box-sizing:border-box}body{margin:0 auto;max-width:1280px;padding:32px clamp(14px,4vw,48px);font:15px/1.5 system-ui;color:light-dark(#171715,#f1f1ef);background:light-dark(#fff,#181816);color-scheme:light dark}
    h1{font-size:clamp(32px,5vw,58px);letter-spacing:-.06em;line-height:1.04;margin:12px 0}aside,figcaption,output{font:600 12px/1.6 monospace}aside{color:light-dark(#c2300e,#ff7a55)}p{opacity:.78;margin:4px 0 18px}h2{font-size:21px;letter-spacing:-.03em;margin:0}a{color:inherit;text-underline-offset:5px;text-decoration:none}a:hover{text-decoration:underline}details,article{padding:24px 0;border-top:1px solid #8885}summary{cursor:pointer;font-weight:600}figure{margin:14px 0 0}img{width:100%;height:auto;display:block;border:1px solid #8884;border-radius:12px}figcaption{margin-bottom:8px}.pair,.compare{display:grid;grid-template-columns: minmax(0,840fr) minmax(0,350fr);gap:18px;align-items:start}.compare{grid-template-columns:1fr 1fr}.compare img{cursor:zoom-in}.compare:has(.expanded){grid-template-columns:1fr}.expanded img{cursor:zoom-out}header{position:sticky;top:0;background:inherit;padding-block:12px;display:flex;align-items:center;gap:12px;z-index:1}input{width:min(380px,65%);padding:11px 15px;border:1px solid #8888;border-radius:10px;font:inherit;background:transparent;color:inherit}output{margin-left:auto}article{scroll-margin:80px}
    .engines{grid-template-columns:repeat(3,minmax(0,1fr))}details>summary{padding-block:4px}summary+.pair{margin-top:14px}
    @media(max-width:720px){.pair,.compare{grid-template-columns:1fr}.pair img:last-child{max-width:350px}.compare img{cursor:auto}}
  </style></head><body><aside>BauplanUI / #{version}</aside><h1>Visual review</h1><p>#{components.size} components · Chromium screenshots at 1440 px in light mode and 390 px in dark mode with touch emulation. Open any component title for the interactive demo.</p>
  #{comparison}
  #{matrix}
  <details open><summary>Rails forms · model binding and request parameters</summary><div class="pair">#{photo('build/visual/light/forms.png', 'Rails form, desktop')}#{photo('build/visual/dark/forms.png', 'Rails form, phone')}</div></details>
  <header><input type="search" aria-label="Filter by component" placeholder="Filter by component…"><output>#{components.size} shown</output></header>
  #{rows.join}
  <script>const rows=[...document.querySelectorAll('article')];document.querySelector('input').oninput=e=>{const q=e.target.value.trim().toLowerCase().replace(/[_ ]/g,'-');for(const row of rows)row.hidden=!row.dataset.name.includes(q);document.querySelector('output').value=rows.filter(r=>!r.hidden).length+' shown'};document.querySelectorAll('figure').forEach(el=>el.onclick=()=>el.classList.toggle('expanded'));</script></body></html>
HTML
