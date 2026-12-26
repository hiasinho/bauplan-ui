# frozen_string_literal: true
module Site
  def guides
    page('docs.html','Getting started','Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Documentation · v#{Timbre::VERSION}</div><h1>Getting started</h1><p>Timbre turns small Ruby hashes or JSON objects into server-rendered Rails interfaces. There’s no JavaScript build step.</p></div>
      <nav class="guide-nav"><a href="#install">Install</a><a href="#render">Render</a><a href="layouts.html">Layouts</a><a href="actions.html">Actions</a><a href="icons.html">Icons</a><a href="forms.html">Rails forms</a><a href="#agents">Agent setup</a><a href="verify.html">Verify</a><a href="#extend">Extend</a></nav>
      <h2 id="install">1. Install in Rails</h2><p>Pin the tagged source in your Gemfile. Timbre uses Phlex for rendering and integrates with ordinary ERB views.</p>
      #{code(%(gem "timbre_ui", github: "hiasinho/timbre-ui", tag: "v#{Timbre::VERSION}"),'Gemfile')}
      #{code("bundle install\nbundle exec timbre install",'Terminal')}
      <p>The installer writes two static files under public/timbre. Re-run it when upgrading. Include them once in the application layout, then mix in the helper.</p>
      #{code(%(<link rel="stylesheet" href="/timbre/timbre.css">\n<script defer src="/timbre/timbre.js"></script>),'Layout head')}
      #{code("module ApplicationHelper\n  include Timbre::Helper\nend",'app/helpers/application_helper.rb')}
      <h2 id="render">2. Render a component</h2><p>Use a single .tmb wrapper to scope tokens. The same tree can come from an agent or your own view. Values are escaped by Phlex. Replace /art/ and /people/ sample paths with your own media, or copy the example files from studio/art and studio/people into public/art and public/people. The installer only copies CSS and JavaScript.</p>
      #{code(%(<main class="tmb" data-theme="light">\n  <%= timbre(ui: :button, label: "New track", icon: :plus,\n             variant: :primary, href: new_track_path) %>\n</main>),'ERB')}
      <p>Try the <a href="components.html">component catalog</a>. Every page includes the rendered result, both input formats and its contract. The <a href="themes.html">theme editor</a> exports CSS you can link after the core stylesheet.</p>
      <h2 id="forms">3. Connect a Rails form</h2><p>Use the <a href="forms.html">Rails FormBuilder and model bindings</a> to infer labels, names, errors and values. For explicit control, pass a tree with named fields as the first argument. The helper delegates routes, CSRF, HTTP verbs and Turbo options to form_with. No form belongs inside another form.</p>
      #{code(%(<%= timbre_form({\n  ui: :card, title: "Playback",\n  children: [{ ui: :switch, label: "Autoplay",\n               name: "user[autoplay]", checked: @user.autoplay }],\n  footer: [{ ui: :button, label: "Save", type: :submit }]\n}, url: user_path(@user), method: :patch) %>),'ERB')}
      <p>The helper enables multipart encoding for file inputs. Use an error summary with stable field IDs to lead people to invalid fields.</p><p>Explicitly use type: :submit. The default is a non-submitting button. Use a unique, stable scope such as scope: dom_id(@user) for Turbo morphs and cached fragments. The default Rails scope separates independently rendered responses.</p>
      <h2 id="agents">4. Set up your agent</h2><p>Point your agent to <a href="llms.txt">llms.txt</a> and the <a href="contract.json">versioned contract</a>. Or hand it one component at a time:</p>
      #{code("bundle exec timbre list\nbundle exec timbre contract dialog\nbundle exec timbre example dialog > dialog.json\nbundle exec timbre check dialog.json\nbundle exec timbre render dialog.json",'Terminal')}
      <p>See <a href="verify.html">Timbre Verify</a> for JSON Schema, multi-error diagnostics and document checks. Errors include the failing path so an agent can fix one slot without rewriting the surrounding screen. Treat authored trees as trusted app configuration, not as arbitrary user submissions. Keep persistence and business rules in Rails.</p>
      <h2 id="extend">5. Compose before extending</h2><p>Register recipes once at application boot. Required slots reject empty arrays and incompatible kinds. Every expanded recipe must still produce its declared kind.</p>
      #{code(File.read('examples/extension.rb'),'Ruby')}
      #{code(File.read('examples/extension.json'),'JSON')}
      <p>Run <code>bin/timbre -r examples/extension.rb check examples/extension.json</code> in the source checkout. The registry also supports new Phlex leaves via <code>Timbre.register</code>. Use those only when the existing nodes cannot express the markup.</p>
      <div class="cta">#{anchor('Explore compositions','compositions.html')}</div></article>
      HTML
    end
    page('themes.html','Themes','Themes') do
      sample_card={ui:'card',title:'Notifications',children:[{ui:'switch',label:'New comments',checked:true},{ui:'checkbox',label:'Weekly digest',checked:true},{ui:'field',label:'Send to',type:'email',icon:'mail',value:'maya@studio.fm'}],footer:[{ui:'button',label:'Save changes',variant:'primary',data:{site:'theme-apply'}}]}
      <<~HTML
      <div class="wrap"><div class="page-head"><div class="eyebrow">Theme studio</div><h1>Make it yours.</h1><p>Change six settings across the entire library. These preferences stay in your browser. Export the CSS for light and dark modes.</p></div>
      <div class="theming">#{controls}<div class="theme-output"><div class="theme-demo">#{render(sample_card)}#{render(example('metric'))}</div>#{code('/* Live theme */','CSS')}</div></div></div>
      HTML
    end
    page('compositions.html','Compositions','Compositions') do
      groups={
        'Release checklist'=>['card','A summary, status and native checkboxes inside one card.',{ui:'card',title:'Release checklist',description:'Golden Hour · Single',children:[
          {ui:'split',children:[{ui:'text',text:'Distribution'},{ui:'badge',label:'In review',tone:'warning',dot:true}]},
          *['Confirm artist credits','Upload final master','Approve cover artwork'].map.with_index { |l,i| {ui:'checkbox',label:l,checked:i<2} }]}],
        'Session details'=>['card','Cover artwork, a compact identity and a status badge.',{ui:'card',media:example('artwork'),children:[{ui:'split',children:[example('person'),{ui:'badge',label:'Live',tone:'positive',dot:true}]}]}],
        'Playback panel'=>['settings','Use the settings archetype to group switches and a choice of quality.',{ui:'settings',title:'Listening preferences',groups:[{ui:'card',children:[example('switch'),example('segments')]}]}],
        'Invite flow'=>['dialog','Combine an action, field and dismissible footer inside a native dialog.',example('dialog')]
      }
      <<~HTML
      <div class="wrap"><div class="page-head"><div class="eyebrow">Recipes</div><h1>Compositions</h1><p>Build a screen from smaller parts. Copy a working tree or explore the full music studio, including audio playback and file export.</p></div>
      <div class="cta">#{anchor('Open studio','studio.html','solid','arrow-up-right')}#{anchor('Write a recipe','docs.html#extend','outline','code-xml')}</div>
      <div class="guide-grid">#{groups.map { |name,(id,notes,node)| %(<section class="recipe"><h2>#{name}</h2><p>#{h notes}</p>#{sample(node,id)}</section>) }.join}</div></div>
      HTML
    end
  end
end
