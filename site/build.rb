# frozen_string_literal: true
# Static documentation: every demo passes through exactly the same renderer as Rails.
require 'cgi'
require 'fileutils'
require 'json'
require 'pp'
Dir.chdir(File.expand_path('..',__dir__))
require_relative '../lib/bauplan_ui'
require_relative 'brand'

module Site
  extend self
  OUT = 'build/site'
  REPO = 'https://github.com/hiasinho/bauplan-ui'
  URL = 'https://hiasinho.github.io/bauplan-ui'
  GITHUB = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor" width="21" height="21"><path d="M12 .7a11.5 11.5 0 0 0-3.63 22.42c.58.1.79-.25.79-.55v-2.14c-3.2.7-3.88-1.36-3.88-1.36-.53-1.32-1.28-1.67-1.28-1.67-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.75 2.71 1.25 3.37.95.1-.74.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.29 1.19-3.09-.12-.29-.52-1.46.12-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.64 1.59.24 2.76.12 3.05.74.8 1.19 1.83 1.19 3.09 0 4.42-2.69 5.39-5.25 5.68.41.36.78 1.06.78 2.14v3.14c0 .31.2.66.79.55A11.5 11.5 0 0 0 12 .7Z"/></svg>'
  CATEGORIES = {
    'Foundations'=>%w[button link button_group badge avatar text typography kbd label separator toggle toggle_group direction],
    'Forms'=>%w[form form_steps field hidden_field fieldset conditional error_summary file_upload multi_select input input_group input_otp textarea checkbox switch select native_select combobox radio_group segments slider calendar date_picker questionnaire],
    'Application layouts'=>%w[app_shell dock page page_header columns master_detail settings_layout filter_bar action_bar],
    'Layout'=>%w[card grid stack split cluster aspect_ratio resizable scroll_area accordion collapsible tabs carousel],
    'Navigation'=>%w[breadcrumb segment_nav navigation_menu pagination sidebar bottom_navigation toolbar menubar command],
    'Overlays'=>%w[dialog alert_dialog drawer sheet dropdown_menu context_menu popover popover_panel hover_card tooltip],
    'Feedback'=>%w[alert toast empty progress spinner skeleton],
    'Data & media'=>%w[table data_table description_list timeline index settings chart metric item person artwork media_row attachment code_block marker bubble message message_scroller trace]
  }
  CATALOG = BauplanUI.catalog
  DEFINITIONS = BauplanUI.registry.dup
  NAMES = CATEGORIES.values.flatten.select { |id| CATALOG[id] }
  PAGES = {'Docs'=>'docs.html','Components'=>'components.html','Compositions'=>'compositions.html','Themes'=>'themes.html','Changelog'=>'changelog.html'}
  PLAYBOOK = 'docs/APPLICATIONS.md'
  SKILL = 'skills/bauplan-ui/SKILL.md'
  GEM_LINE = %(gem "bauplan_ui", github: "hiasinho/bauplan-ui", tag: "v#{BauplanUI::VERSION}")
  INSTALL_PROMPT = <<~TEXT.chomp
    Install BauplanUI in this Rails app. Check existing setup first. Keep current screens intact and ask before changing a version pin.

    1. Add this to the Gemfile if missing:
       #{GEM_LINE}

    2. Run `bundle install` and `bundle exec bauplan-ui install` from the Rails root. Read #{SKILL} in the directory returned by `bundle show bauplan_ui`. If the project uses agent skills, copy it there without overwriting local edits.

    3. Include BauplanUI::Helper in ApplicationHelper. In the layout head, load /bauplan-ui/bauplan-ui.css and defer /bauplan-ui/bauplan-ui.js once. Wrap only BauplanUI content in an element with class="bpu". In a new layout, use <body class="bpu" data-bpu-fields> to style ordinary Rails fields too.

    4. Run `bundle exec bauplan-ui doctor` for installed files, `bundle exec bauplan-ui verify` for the registry and relevant app tests. In a temporary Rails view, try:
       <div class="bpu"><%= bauplan_ui(ui: :button, label: "Preview") %></div>
       Check styling and both asset requests in a local browser. Remove temporary code.

    Report the version, changes and checks, including any you skipped. Do not commit or deploy.
  TEXT
  # Served as written. AGENT.md and README.md come along because the playbook links to them.
  SOURCES = [PLAYBOOK, SKILL, 'AGENT.md', 'README.md', 'lib/bauplan_ui/en.json', 'rubocop/README.md',
             'docs/COMPONENTS.md', 'stylelint/README.md', 'examples/revision_board.rb',
             'examples/revision_board.css', 'examples/revision_board.states.mjs', 'examples/decision_dialog.rb']
  def h(obj) = CGI.escapeHTML(obj.to_s)
  def slug(id) = id.tr('_','-')
  def title(id) = {'input_otp'=>'Input OTP','kbd'=>'Kbd','menubar'=>'Menubar','textarea'=>'Textarea','combobox'=>'Combobox','index'=>'Index screen'}.fetch(id){ id.tr('_',' ').capitalize }
  def prefix = @depth || ''
  def link(id) = "#{prefix}components/#{slug(id)}.html"
  def example(id) = CATALOG.fetch(id).fetch('example')
  def write(path,content)
    dest=File.join(OUT,path)
    FileUtils.mkdir_p(File.dirname(dest))
    File.write(dest,content)
  end
  def render(node)
    @count = @count.to_i+1
    BauplanUI.render(JSON.parse(node.to_json), scope:"demo-#{@count}").gsub(%r{src="/(art|people)/}) { %(src="#{prefix}#{$1}/) }
  end
  def icon(name)
    @icons ||= {}
    @icons[name] ||= BauplanUI.render(ui:'button',label:'Icon',icon:name).match(/<svg.*?<\/svg>/m)[0]
  end
  def btn(label,icon_name,action,variant='outline',only=false)
    render(ui:'button',label:label,icon:icon_name,icon_only:only,variant:variant,data:{site:action})
  end
  def anchor(label,href,kind='solid',symbol='arrow-right')
    %(<a href="#{href}" class="bpu-btn" data-variant="#{kind}" data-size="lg"><span class="bpu-btn-body">#{h label}#{icon(symbol) if symbol}</span></a>)
  end
  def swatches
    %w[#ff5526 #3675e9 #8655df #008968 #353637].zip(%w[Ember Cobalt Violet Jade Carbon]).map do |hex,name|
      %(<button class="swatch" type="button" title="#{name}" aria-label="#{name}" aria-pressed="#{name=='Ember'}" data-swatch="#{hex}" style="--swatch:#{hex}">#{icon('check')}</button>)
    end.join
  end
  def controls
    <<~HTML
    <div class="theme-set"><div class="palette">#{swatches}<input type="color" id="color" aria-label="Custom accent" value="#ff5526"></div>
    <label class="range-row">Radius <input type="range" id="corners" min="0" max="30" value="16"><output id="round">16px</output></label>
    #{render(ui:'segments',label:'Density',name:'theme-spacing',options:{compact:'Compact',standard:'Default',comfortable:'Roomy'},value:'standard')}
    #{render(ui:'select',id:'base',label:'Base color',options:{neutral:'Porcelain',cool:'Slate',warm:'Sand'})}
    #{render(ui:'select',id:'face',label:'Typeface',options:{inter:'Inter',system:'System',mono:'Monospace'})}
    #{render(ui:'segments',label:'Elevation',name:'theme-depth',options:{none:'Flat',soft:'Soft',raised:'Raised'},value:'soft')}
    <div class="toolrow">#{btn('Reset','rotate-ccw','reset','ghost')}#{btn('Export CSS','download','export','solid')}</div></div>
    HTML
  end
  def code(text,label='Ruby')
    %(<div class="snippet"><div><span>#{label}</span>#{btn('Copy','copy','copy','ghost')}</div><pre tabindex="0"><code>#{h text.rstrip}</code></pre></div>)
  end
  def header(active)
    nav=PAGES.map { |name,url| %(<a href="#{prefix}#{url}"#{' aria-current="page"' if name==active}>#{name}</a>) }.join
    <<~HTML
    <a class="jump" href="#content">Skip to content</a>
    <header class="top"><div class="wrap top-inner"><a href="#{prefix}index.html" class="brand">#{Brand::LOGO}BauplanUI</a>
    <nav aria-label="Main">#{nav}</nav><div class="site-tools">
    <button class="find" type="button" data-site="search" aria-label="Search docs ⌘ K">#{icon('search')}<span>Search docs</span><kbd>⌘ K</kbd></button>
    <a class="repo" href="#{REPO}" aria-label="GitHub repository" title="GitHub repository">#{GITHUB}</a>
    <button class="site-square" type="button" data-site="mode" aria-label="Toggle dark mode" title="Toggle dark mode">#{icon('moon')}#{icon('sun')}</button>
    <button class="site-square nav-open" type="button" data-site="navigation" aria-label="Navigation" aria-expanded="false">#{icon('menu')}</button></div></div></header>
    HTML
  end
  def page(path,caption,active=nil,description:nil)
    @depth='../'*path.count('/')
    @count=0
    name=caption.empty? ? 'BauplanUI | Rails components for coding agents' : "#{h caption} · BauplanUI"
    hero=path=='index.html'
    desc=h(description || 'BauplanUI checks Ruby hashes and JSON objects against a component contract and renders HTML in Rails views. Try the examples and copy the code.')
    body=yield
    write(path,<<~HTML)
    <!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>#{name}</title>
    <meta name="description" content="#{desc}"><meta property="og:title" content="#{name}"><meta property="og:description" content="#{desc}"><meta property="og:image" content="#{URL}/mark.webp">
    <link rel="icon" href="#{prefix}favicon.svg"><link rel="preload" as="font" href="#{prefix}inter.woff2" type="font/woff2" crossorigin>
    <link rel="stylesheet" href="#{prefix}bauplan-ui.css"><link rel="stylesheet" href="#{prefix}site.css"><style id="live-theme"></style>
    #{'<link rel="stylesheet" href="examples/revision_board.css">' if path=='themes.html'}
    <script defer src="#{prefix}bauplan-ui.js"></script><script defer src="#{prefix}theme.js"></script><script defer src="#{prefix}search.js"></script><script defer src="#{prefix}site.js"></script>#{'<script defer src="home.js"></script>' if hero}</head>
    <body class="bpu" data-root="#{prefix}" data-theme="light"><script>try{document.body.dataset.theme=localStorage.getItem('bauplan_ui.mode')||'light'}catch{}</script>
    #{header(active)}<main id="content">#{body}</main>
    <footer class="site-footer wrap"><a class="brand" href="#{prefix}index.html">#{Brand::LOGO}BauplanUI</a><span><a href="#{prefix}changelog.html">Changelog · v#{BauplanUI::VERSION}</a></span><div><a href="#{prefix}docs.html#new-app">New apps</a><a href="#{prefix}layouts.html">Layouts</a><a href="#{prefix}forms.html">Rails forms</a><a href="#{prefix}actions.html">Actions</a><a href="#{prefix}icons.html">Icons</a><a href="#{prefix}contract.json">JSON contract</a><a href="#{prefix}llms.txt">llms.txt</a><a href="#{REPO}">GitHub ↗</a></div></footer>
    <dialog aria-label="Search the library" id="finder" class="site-pop"><div class="search-head">#{icon('search')}<input type="search" aria-label="Search components" placeholder="Search components, guides and examples…" autocomplete="off">#{btn('Close','x','close','ghost',true)}</div><div class="results"></div></dialog>
    #{unless path=='themes.html' then %(<dialog id="tuner" class="site-pop" aria-label="Customize"><div class="toolrow"><h2>Customize</h2>#{btn('Close','x','close','ghost',true)}</div>#{controls}</dialog>) end}
    <div class="notice" role="status"></div></body></html>
    HTML
  end
  def home
    drawings = [
      ['Mark', 'BauplanUI', 'The BauplanUI B in graphite, vermilion and ultramarine on a dimensioned drawing'],
      ['Model', 'West studio', 'West studio scale model with a red tower, a blue stairwell and a roof terrace'],
      ['Plan', 'West studio', 'Roof plan of West studio'],
      ['Elevation', 'West studio', 'Front elevation of West studio']
    ]
    page('index.html','') do
      project={ui:'card',data:{sample:'project'},media:{ui:'artwork',src:'/art/studio.webp',alt:'West studio windows and roof terrace'},children:[
        {ui:'split',children:[{ui:'stack',gap:'xs',children:[{ui:'text',text:'West studio',role:'heading'},{ui:'text',text:'Window assembly',role:'muted'}]},
        {ui:'button',label:'Bookmark West studio',variant:'ghost',pressed:false,icon_only:true,icon:'bookmark',data:{site:'bookmark'}}]}]}
      team={ui:'card',title:'Project access',data:{sample:'team'},actions:[{ui:'button',label:'Invite',icon:'plus',size:'sm',data:{site:'invite'}}],children:[
        ['Maya Chen','maya','editor'],['Felix Hart','felix','viewer'],['June Park','june','editor']].map { |name,id,role| {ui:'person',label:name,src:"/people/#{id}.jpg",detail:"#{id}@studio.example",actions:[{ui:'select',label:"Role for #{name}",hidden_label:true,value:role,options:{editor:'Can edit',viewer:'Can view'}}]} }}
      <<~HTML
      <section class="wrap hero"><div class="intro"><a class="release" href="changelog.html"><span></span>BauplanUI v#{BauplanUI::VERSION.split('.').first(2).join('.')} #{icon('arrow-right')}</a>
      <h1>Form follows<br>specification<span>.</span></h1>
      <p>A Rails UI library for coding agents. Combine #{NAMES.size} components in Ruby or JSON. BauplanUI checks each property and renders the HTML.</p>
      <div class="cta">#{anchor('Get started','docs.html')}<template id="install-action">#{render(ui:'button',label:'Copy install prompt',icon:'copy',size:'lg',variant:'outline',data:{site:'install',prompt:INSTALL_PROMPT})}</template></div></div>
      <figure class="model"><img fetchpriority="high" src="mark.webp" width="1350" height="990" alt="#{h drawings.first.last}">
      <figcaption><span>#{drawings.first[1]}</span><div role="group" aria-label="Drawing view">
      #{drawings.map.with_index { |(view,subject,description),i| %(<button type="button" data-drawing="#{view.downcase}" data-subject="#{subject}" data-description="#{h description}" aria-pressed="#{i.zero?}">#{view}</button>) }.join}</div></figcaption></figure></section>
      <section id="examples" class="wrap"><div class="sample-head"><div class="sample-tabs" role="group" aria-label="Preview screens">
      #{['Studio','Workspace','Settings'].map.with_index { |name,i| %(<button data-sample-tab="#{i}" aria-pressed="#{i.zero?}">#{name}</button>) }.join}</div>
      <div class="toolrow"><div class="palette">#{swatches}</div>#{btn('Customize','sliders-horizontal','tune')}</div></div>
      <div class="sample-grid" data-sample-view="0">#{render(project)}#{render(example('metric'))}#{render(team)}</div>
      <div data-sample-view="1" hidden>#{render(example('index').merge('title'=>'Project register','description'=>'Status by project'))}</div>
      <div data-sample-view="2" hidden>#{render(example('settings'))}</div>
      <div class="inline-links"><a href="components.html">Browse components #{icon('arrow-right')}</a><a href="compositions.html">See combined examples #{icon('arrow-right')}</a><a href="studio.html">Open the studio #{icon('arrow-up-right')}</a></div></section>
      <section class="wrap explain"><div><div class="eyebrow">Code example</div><h2>The same button in Ruby and JSON</h2><p>Switch between the Ruby hash and the JSON object. BauplanUI applies the same rules to both and renders identical HTML.</p><a class="text-link" href="docs.html#agents">Set up your agent #{icon('arrow-right')}</a></div>#{sample(example('button'),'button',compact:true)}</section>
      <dialog class="site-pop invite" id="invite" aria-label="Invite to project"><form><div class="toolrow"><h2>Invite to project</h2>#{btn('Close','x','close','ghost',true)}</div><p>This demo adds a name to the list without sending an email.</p>#{render(ui:'field',label:'Email address',name:'email',required:true,type:'email',placeholder:'name@studio.example')}#{render(ui:'button',label:'Add collaborator',variant:'primary',type:'submit',full:true)}</form></dialog>
      HTML
    end
  end

  def ruby_literal(obj,depth=0)
    case obj
    when Array,Hash
      open,close=obj.is_a?(Array) ? ['[',']'] : ['{','}']
      items=obj.is_a?(Array) ? obj.map { |v| ruby_literal(v,depth+1) } : obj.map { |k,v| (k.to_s.match?(/\A[a-z_][a-z0-9_]*\z/) ? "#{k}: " : "#{k.to_s.inspect} => ") + ruby_literal(v,depth+1) }
      short=open+items.join(', ')+close
      return short if short.length+depth*2<59 && !short.include?("\n")
      indent='  '*depth
      open+"\n#{indent}  "+items.join(",\n#{indent}  ")+"\n#{indent}"+close
    else obj.inspect
    end
  end
  def sample(node,id,compact:false)
    if node['ui'] == 'popover_panel'
      node = {'ui'=>'stack', 'align'=>'start', 'children'=>[
        {'ui'=>'button', 'label'=>'Review notes', 'popover_target'=>node.fetch('id')}, node]}
    elsif node['ui'] == 'form_steps'
      node = {'ui'=>'form', 'method'=>'post', 'url'=>'/visits', 'children'=>[node]}
    elsif node['ui'] == 'conditional'
      source = {'ui'=>'checkbox', 'id'=>node.fetch('source'), 'label'=>'Schedule a site visit', 'checked'=>true}
      node = {'ui'=>'stack', 'children'=>[source, node]}
    end
    ruby=ruby_literal(node)
    json=JSON.pretty_generate(node)
    wide=%w[app_shell dock page page_header columns master_detail settings_layout filter_bar action_bar bottom_navigation description_list timeline pagination grid sidebar data_table index settings table navigation_menu resizable toolbar menubar message_scroller].include?(id)
    wide ||= node['ui'] == 'grid'
    slim=%w[button link badge avatar kbd switch checkbox dialog command drawer sheet toggle toggle_group tabs alert_dialog toast dropdown_menu context_menu tooltip popover hover_card spinner label text].include?(id)
    <<~HTML
    <div class="sample#{' compact' if compact}" data-id="#{id}">
      <div class="preview #{wide ? 'wide' : slim ? 'slim' : ''}"><div class="mount">#{render(node)}#{'<p class="bpu-text" data-role="muted">This field is hidden. The code shows its name and value.</p>' if node['ui']=='hidden_field'}</div>#{pager_states(node) if id=='pagination'}</div>
      <div class="snippet"><div><div class="lang"><button aria-pressed="true" data-lang="0">Ruby</button><button aria-pressed="false" data-lang="1">JSON</button></div>#{btn('Copy','copy','copy','ghost')}</div><pre tabindex="0"><code>#{h "<%= bauplan_ui(#{ruby}) %>"}</code></pre><pre tabindex="0" hidden><code>#{h json}</code></pre></div>
    </div>
    HTML
  end
  def sidebar(id)
    groups=CATEGORIES.map do |name,ids|
      entries=(ids & NAMES).map { |k| %(<a href="#{link(k)}"#{' aria-current="page"' if k==id}>#{title(k)}</a>) }.join
      next if entries.empty?
      %(<section><h3>#{h name}</h3>#{entries}</section>)
    end.join
    %(<aside class="catalog"><a href="#{prefix}components.html">All components<span>#{NAMES.size}</span></a>#{groups}</aside>)
  end
  def directory
    page('components.html','Components','Components') do
      groups=CATEGORIES.map do |name,ids|
        entries=(ids & NAMES).map do |k|
          %(<a href="#{link(k)}"><span>#{title(k)} #{icon('arrow-up-right')}</span><small>#{h CATALOG[k]['description']}</small></a>)
        end.join
        next if entries.empty?
        %(<section class="directory-group"><h2>#{h name}</h2><div class="links">#{entries}</div></section>)
      end.join
      %(<div class="wrap book">#{sidebar(nil)}<article><div class="eyebrow">Library · #{NAMES.size} components</div><h1>Components</h1><p class="lead">Choose a component to try it, copy the code or check which values each property accepts.</p><div class="filter">#{render(ui:'field',type:'search',label:'Filter components',hidden_label:true,id:'filter',placeholder:'Filter components…',icon:'search')}</div>#{groups}<p class="none" hidden>No matching components.</p></article></div>)
    end
  end
  def describe(type)
    case type
    when Array then type.join(' | ')
    when Hash
      if (key = %i[integer number].find { |k| type.key?(k) })
        return "#{key}: #{type[key].join(' to ')}"
      end
      return "row: cells of #{describe(type[:row])} or {label, cells, href or action}" if type[:row]
      return "list of #{describe(type[:list])}" if type[:list]
      return "slot: #{type[:slot].join(' · ')}#{' (required)' if type[:min]}" if type[:slot]
      return "node: #{type[:node].join(' · ')}" if type[:node]
      return 'record: '+(type[:record].keys.map(&:to_s)+type.fetch(:optional,{}).keys.map { |k| "#{k}?" }).join(', ') if type[:record]
      type.to_json
    else type.to_s
    end
  end
  def component(id)
    meta=CATALOG.fetch(id);definition=DEFINITIONS.fetch(id);bindings=BauplanUI.interaction_paths(definition);group=CATEGORIES.find { |_,ids| ids.include?(id) }.first
    page("components/#{slug(id)}.html",title(id),'Components',description:meta['description']) do
      table=%i[required optional].map do |field|
        definition[field].map { |k,v| %(<tr><td><code>#{h k}</code></td><td>#{field}</td><td>#{h describe(v)}</td></tr>) }.join
      end.join
      variants=meta.fetch('variants',{}).map { |label,node| %(<h3>#{h label}</h3>#{sample(node,id)}) }.join
      prev_id=NAMES[NAMES.index(id)-1];next_id=NAMES[(NAMES.index(id)+1)%NAMES.size]
      <<~HTML
      <div class="wrap book">#{sidebar(id)}<article>
      <div class="crumb"><a href="../components.html">Components</a> #{icon('chevron-right')} #{h group}</div>
      <div class="toolrow"><h1>#{title(id)}</h1>#{btn('Customize','sliders-horizontal','tune')}</div>
      <p class="lead">#{h meta['description']}</p><div id="preview">#{sample(meta.fetch('example'),id)}</div>
      <h2>Usage</h2>#{meta.fetch('notes').split("\n\n").map { |paragraph| "<p>#{h paragraph}</p>" }.join}
      <p class="assist">#{h behavior(id)} · #{'<a href="../forms.html">Rails forms</a> · ' if BauplanUI::FORM_CONTROLS.include?(id) || %w[form form_steps conditional error_summary fieldset].include?(id)}#{'<a href="../actions.html">Connect actions</a> · ' unless bindings.empty?}<a href="../contract/#{slug(id)}.json">Node contract ↗</a></p>
      #{if meta['adaptive']
        %(<p class="assist"><a href="../layouts.html">How the layout adapts to the available width</a></p>)
      end}
      #{unless bindings.empty?
        rows=bindings.map { |path,keys| %(<tr><td><code>#{h path.sub('$',id)}</code></td><td>#{h keys.join(', ')}</td></tr>) }.join
        %(<h3>Where to bind actions</h3><div class="props"><table><thead><tr><th>Target</th><th>Properties</th></tr></thead><tbody>#{rows}</tbody></table></div>)
      end}
      #{variants.empty? ? '' : '<h2>Examples</h2>'+variants}
      <h2>Properties</h2><div class="props"><table><thead><tr><th>Name</th><th>Presence</th><th>Accepted values</th></tr></thead><tbody>#{table}</tbody></table></div>
      #{unless definition[:rules].empty? && meta.fetch('defaults',{}).empty?
        %(<details class="schema"><summary>Defaults and validation rules</summary>#{code(JSON.pretty_generate({defaults:meta.fetch('defaults',{}),rules:definition[:rules]}),'JSON')}</details>)
      end}
      #{code("bundle exec bauplan-ui contract #{id} --compact\nbundle exec bauplan-ui example #{id} | bundle exec bauplan-ui check",'Agent CLI')}
      <div class="inline-links"><a href="#{link(prev_id)}">#{icon('arrow-left')} #{title(prev_id)}</a><a href="#{link(next_id)}">#{title(next_id)} #{icon('arrow-right')}</a></div></article></div>
      HTML
    end
  end
  def behavior(id) = CATALOG[id]['behavior'] || (BauplanUI::ENHANCED.include?(id) ? 'Load bauplan-ui.js for interactive controls.' : 'BauplanUI renders this component on the server.')

  def generate
    raise "Missing or stale component pages" unless NAMES.sort == DEFINITIONS.keys.sort && CATALOG.keys.sort == NAMES.sort
    FileUtils.mkdir_p(OUT)
    FileUtils.cp('studio/inter.woff2',OUT)
    %w[art people].each do |dir|
      FileUtils.mkdir_p("#{OUT}/#{dir}")
      FileUtils.cp(Dir["studio/#{dir}/*.{jpg,webp}"],"#{OUT}/#{dir}")
    end
    %w[mark.webp model.webp plan.webp elevation.webp site.css site.js home.js].each { |f| FileUtils.cp("site/#{f}",OUT) }
    FileUtils.cp('assets/theme.js',OUT)
    FileUtils.cp('build/index.html',"#{OUT}/studio.html") if File.file?('build/index.html')
    write('bauplan-ui.css',BauplanUI.asset('css'))
    write('bauplan-ui.js',BauplanUI.asset('js'))
    write('favicon.svg',Brand::FAVICON)
    write('.nojekyll','')
    write('contract.json',JSON.pretty_generate(BauplanUI.contract))
    write('schema.json', JSON.pretty_generate(BauplanUI.schema))
    write('tokens.json', JSON.pretty_generate(BauplanUI.component_tokens))
    # Export plain string keys for Rails, without Ruby-specific YAML tags.
    require 'yaml'
    write('en.yml', YAML.dump('en' => {'bauplan_ui' => JSON.parse(BauplanUI::ENGLISH.to_json)}))
    SOURCES.each do |file|
      FileUtils.mkdir_p(File.dirname("#{OUT}/#{file}"))
      FileUtils.cp(file,"#{OUT}/#{file}")
    end
    write('install.txt',INSTALL_PROMPT+"\n")
    start="## New Rails application\n\n- [Install prompt](#{URL}/install.txt): install BauplanUI in a Rails app.\n- [Rails layouts](#{URL}/docs.html#rails-layouts): shared shell and independent editors.\n- [Style ordinary Rails fields](#{URL}/forms.html#native): keep Rails helpers and tag helpers.\n- [Multi-step forms](#{URL}/forms.html#steps): validate a step and hand off a draft.\n- [Keyboard focus](#{URL}/verify.html#focus): detect controls behind sticky footers.\n- [Rails response checks](#{URL}/verify.html#response): lint the assembled page.\n- [Changelog](#{URL}/changelog.html) and [release data](#{URL}/changelog.json): additions, changes, fixes and removals by version.\n- [Project components](#{URL}/docs/COMPONENTS.md): composition, Stylelint and preview checks.\n- [CSS tokens](#{URL}/tokens.json): public properties for project CSS.\n- [Translation keys](#{URL}/en.yml): English defaults and placeholders.\n- [Optional RuboCop checks](#{URL}/verify.html#rubocop): literal Ruby nodes.\n- [Application playbook](#{URL}/#{PLAYBOOK}): job, permissions, states, design criteria and proof before components.\n- [Agent skill](#{URL}/#{SKILL}): the same method as a reusable skill."
    write('llms.txt',"# BauplanUI v#{BauplanUI::VERSION}\n\n#{start}\n\n#{File.read('AGENT.md')}\n\n## Components\n"+NAMES.map { |id| "- [#{title(id)}](#{URL}/contract/#{slug(id)}.json): #{CATALOG[id]['description']}" }.join("\n"))
    search=PAGES.merge('Adaptive layouts'=>'layouts.html','Rails forms'=>'forms.html','Actions'=>'actions.html','Icons'=>'icons.html','BauplanUI Verify'=>'verify.html').merge('Install prompt'=>'docs.html#install-prompt','Rails layouts and workflow guides'=>'docs.html#rails-layouts','Style ordinary Rails fields'=>'forms.html#native','Multi-step forms and draft handoff'=>'forms.html#steps','Check keyboard focus'=>'verify.html#focus','Check a Rails response'=>'verify.html#response','Live theme preferences'=>'themes.html#preferences','New app playbook'=>PLAYBOOK,'Agent skill'=>SKILL,'RuboCop'=>'verify.html#rubocop','Component tokens'=>'themes.html#tokens','Stylelint and project previews'=>'themes.html#project','Inline text'=>'docs.html#inline','Custom openers'=>'docs.html#openers','Phlex components'=>'docs.html#phlex','Turbo drafts and Action Cable'=>'forms.html#drafts','Translations'=>'docs.html#translations').map { |name,url| [name,url,'Guide'] }+NAMES.map { |k| [title(k),link(k),CATEGORIES.key(CATEGORIES.values.find { |ids| ids.include?(k) })] }
    search.concat(release_search)
    write('search.js',"window.BauplanUIIndex=#{search.to_json};")
    home
    directory
    NAMES.each do |id|
      write("contract/#{slug(id)}.json",JSON.pretty_generate(BauplanUI.contract(id)))
      component(id)
    end
    guides
    changelog
    action_guide
    form_guide
    verify_guide
    layout_guide
    icons_guide
    puts "Generated #{NAMES.size} component pages in #{OUT}."
  end
end
require_relative 'guides'
require_relative 'changelog'
require_relative 'layouts'
require_relative 'verify'
require_relative 'interaction'
require_relative 'forms'
Site.generate
