# frozen_string_literal: true
module Site
  def token_groups
    BauplanUI.component_tokens.group_by { |_, token| token.fetch("group") }.map do |group, tokens|
      rows = tokens.map do |name, token|
        swatch = %(<span class="token-color" aria-hidden="true" style="background:var(#{name})"></span>) if %w[color chart].include?(group)
        %(<div><dt>#{swatch}<code>#{name}</code></dt><dd>#{h token.fetch("description")}</dd></div>)
      end
      %(<details class="token-group"><summary>#{group.capitalize} <span>#{rows.size}</span></summary><dl>#{rows.join}</dl></details>)
    end.join
  end

  def guides
    page('docs.html','Getting started','Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Documentation · v#{BauplanUI::VERSION}</div><h1>Getting started</h1><p>Pass a Ruby hash or JSON object to a Rails view. BauplanUI renders the HTML on the server. You can use the JavaScript file without a build step.</p></div>
      <nav class="guide-nav"><a href="#install-prompt">Install prompt</a><a href="#new-app">New app</a><a href="#install">Install</a><a href="#render">Render</a><a href="#rails-layouts">Rails layouts</a><a href="#inline">Inline text</a><a href="#translations">Translations</a><a href="layouts.html">Layouts</a><a href="actions.html">Actions</a><a href="icons.html">Icons</a><a href="forms.html">Rails forms</a><a href="#agents">Agent setup</a><a href="verify.html">Verify</a><a href="#extend">Extend</a></nav>
      <h2 id="install-prompt">Install with a coding agent</h2>
      <p>Paste this prompt into your agent with the Rails project open. <a href="install.txt">Plain text</a> · <a href="#install">Manual install</a></p>
      #{code(INSTALL_PROMPT,'Install prompt')}
      <h2 id="new-app">Start a new application</h2><p>Write down the job, permissions, states and small-screen criteria before you choose components. The <a href="#{PLAYBOOK}">application playbook</a> works through an example from the first note to the handoff. The <a href="#{SKILL}">BauplanUI skill</a> gives your agent the same method.</p>
      <h2 id="install">1. Install in Rails</h2><p>Add this release to your Gemfile. BauplanUI uses Phlex to render components in your ERB views.</p>
      #{code(GEM_LINE,'Gemfile')}
      #{code("bundle install\nbundle exec bauplan-ui install\nbundle exec bauplan-ui doctor",'Terminal')}
      <p>The installer copies the stylesheet, script and optional <a href="themes.html#preferences">theme compiler</a> into <code>public/bauplan-ui</code>. The doctor command compares the three files with the installed gem. Load the stylesheet and main script in your application layout and include the helper in <code>ApplicationHelper</code>.</p>
      #{code(%(<link rel="stylesheet" href="/bauplan-ui/bauplan-ui.css">\n<script defer src="/bauplan-ui/bauplan-ui.js"></script>),'Layout head')}
      #{code("module ApplicationHelper\n  include BauplanUI::Helper\nend",'app/helpers/application_helper.rb')}
      <h3 id="propshaft">Serve assets with Propshaft</h3>
      <p>Instead of the installer, add the prebuilt files to the asset path. Propshaft fingerprints them alongside your application assets. The optional theme compiler is <code>bauplan-ui/theme</code>.</p>
      #{code('Rails.application.config.assets.paths << BauplanUI.asset_path','config/initializers/assets.rb')}
      #{code(%(<%= stylesheet_link_tag "bauplan-ui/bauplan-ui", "data-turbo-track": "reload" %>\n<%= stylesheet_link_tag :app, "data-turbo-track": "reload" %>\n<%= javascript_include_tag "bauplan-ui/bauplan-ui", "data-turbo-track": "reload", defer: true %>),'ERB')}
      <h2 id="render">2. Render a component</h2><p>Wrap the components in an element with <code>class="bpu"</code> to apply the theme. Phlex escapes text and attribute values.</p>
      #{code(%(<main class="bpu" data-theme="light">\n  <%= bauplan_ui(ui: :button, label: "New project", icon: :plus,\n             variant: :primary, href: new_project_path) %>\n</main>),'ERB')}
      <p>The <a href="components.html">catalog</a> shows each example in Ruby and JSON. The installer skips sample images. Replace <code>/art/</code> and <code>/people/</code> with your own paths or copy those folders from <code>studio/</code> into <code>public/</code>.</p><p>To change the theme, export CSS from the <a href="themes.html">theme editor</a> and load it after <code>bauplan-ui.css</code>.</p>
      <h2 id="rails-layouts">Rails layouts</h2>
      #{readme("Rails layouts").sub("#{REPO}/blob/main/examples/decision_dialog.rb","examples/decision_dialog.rb")}
      <h2 id="inline">Inline text</h2>
      #{readme("Inline text")}
      <h3>Translated sentences</h3>
      #{readme("Translated sentences")}
      <h2 id="translations">Translations</h2>
      #{readme("Translations").sub("#{URL}/en.yml", "en.yml")}
      <h2 id="forms">3. Connect a Rails form</h2><p>Use <a href="forms.html">model bindings</a> to read field names, labels, values and errors from Rails. You can also name each field yourself, as in this example. <code>bauplan_ui_form</code> calls <code>form_with</code> for routing, request methods, CSRF protection and Turbo options. Never nest forms. For <a href="forms.html#independent">independent forms in one layout</a>, use <code>form</code> nodes. A <a href="components/conditional.html">conditional</a> node shows fields that depend on another control.</p>
      #{code(%(<%= bauplan_ui_form({\n  ui: :card, title: "Drawing view",\n  children: [{ ui: :switch, label: "Show dimensions",\n               name: "user[show_dimensions]", checked: @user.show_dimensions }],\n  footer: [{ ui: :button, label: "Save", type: :submit }]\n}, url: user_path(@user), method: :patch) %>),'ERB')}
      <p>Set <code>type: :submit</code> on the save button. The default button does not submit the form. For file inputs, the helper enables multipart encoding.</p><p>Give fields stable IDs so the error summary can link to them. By default, Rails helpers generate a new scope for each render. To keep IDs stable across Turbo morphs or cached fragments, pass a unique scope such as <code>scope: dom_id(@user)</code>.</p>
      <h2 id="agents">4. Set up your agent</h2><p>Give your agent the <a href="llms.txt">authoring instructions</a> and the <a href="#{SKILL}">BauplanUI skill</a>. The gem ships the skill. For Claude Code, copy it into your app:</p>
      #{code(%(mkdir -p .claude/skills/bauplan-ui\ncp "$(bundle show bauplan_ui)/#{SKILL}" .claude/skills/bauplan-ui/),'Terminal')}
      <p>Start with a workflow: <code>guide screens</code>, <code>guide forms</code>, <a href="forms.html#steps"><code>guide workflows</code></a>, <code>guide overlays</code> or <code>guide actions</code>. Filter by component kind and look up the constraints on one component. The full <a href="contract.json">component contract</a> has everything.</p>
      #{code("bundle exec bauplan-ui guide screens\nbundle exec bauplan-ui list --details --kind screen,layout,group\nbundle exec bauplan-ui contract dialog --compact\nbundle exec bauplan-ui example dialog > dialog.json\nbundle exec bauplan-ui check dialog.json\nbundle exec bauplan-ui render dialog.json",'Terminal')}
      <p><a href="verify.html">BauplanUI Verify</a> reports the path to each invalid property. Your agent can fix that property and run the check again.</p><p>Only render trees that your app defines. Never accept a tree from a request. Keep business rules and database writes in Rails.</p>
      <h2 id="extend">5. Register a recipe</h2><p>A recipe combines existing components under a new name. Register it once when Rails starts. Each required slot needs at least one component of an allowed kind. The recipe must return the kind it declares.</p><p>Add <code>description:</code> and <code>example:</code>, and your node appears in <code>list</code>, <code>contract</code>, <code>schema</code> and <code>example</code> like a built-in one. The example must render outside Rails. For your own content inside a library overlay button, use <a href="#{REPO}/blob/main/AGENT.md#project-components"><code>register_opener</code></a>.</p>
      #{code(File.read('examples/extension.rb'),'Ruby')}
      #{code(File.read('examples/extension.json'),'JSON')}
      #{code("bin/bauplan-ui -r examples/extension.rb contract release_card --compact\nbin/bauplan-ui -r examples/extension.rb check examples/extension.json",'Terminal · source checkout')}
      <p>Load app registrations with <code>-r</code>. If you need HTML that no component renders, define a Phlex component with <code>BauplanUI.register</code>. A <a href="icons.html#custom">project icon</a> only needs its path data.</p>
      <p>See how the <a href="themes.html#project">drawing review board</a> combines built-in controls with project CSS. Use <code>bauplan-ui tokens</code> to discover the public properties.</p>
      <h3 id="openers">Custom openers</h3>
      #{readme('Custom openers')}
      <h3 id="phlex">Phlex components</h3>
      #{readme('Phlex components')}
      <h3 id="objects">Pass a Ruby object to a renderer</h3>
      <p>Recipes and JSON trees work with portable data, and that remains the default. A trusted renderer can instead require an instance of a named Ruby class with <code>{ruby: Inspection}</code>. A new kind such as <code>:inspection</code> fits only the slots that name it; <code>fits: :content</code> also places the leaf in ordinary content slots, including a card.</p>
      #{code(<<~RUBY, 'config/initializers/ui.rb')}
        Inspection = Data.define(:room, :passed, :total)

        BauplanUI.register :inspection, kind: :inspection, fits: :content,
          required: {inspection: {ruby: Inspection}},
          optional: BauplanUI::BASE do |n|
          record = n[:inspection]
          p(**attrs(n), class: "bpu-text") do
            plain "\#{record.room}: \#{record.passed} of \#{record.total} checks passed"
          end
        end
      RUBY
      #{code(<<~ERB, 'ERB')}
        <%= bauplan_ui(ui: :card, title: "Site visit", children: [
          {ui: :inspection, inspection: Inspection.new(room: "Model shop", passed: 7, total: 8)}
        ]) %>
      ERB
      <p>Object properties work only at the top level of a renderer's <code>required</code> or <code>optional</code> map. Omit optional object properties in portable examples. A node that requires one cannot be rendered from JSON or take an <code>example:</code>. Load the object in your controller; BauplanUI never looks it up from the request. The class is captured when you register it, so use one that Rails does not reload.</p>
      <div class="cta">#{anchor('See combined examples','compositions.html')}</div></article>
      HTML
    end
    # Load the project example only after exporting the built-in contracts.
    require_relative '../examples/revision_board'
    page('themes.html','Themes','Themes') do
      sample_card={ui:'card',title:'Notifications',children:[{ui:'switch',label:'New comments',checked:true},{ui:'checkbox',label:'Weekly digest',checked:true},{ui:'field',label:'Send to',type:'email',icon:'mail',value:'maya@northroom.example'}],footer:[{ui:'button',label:'Save changes',variant:'primary',data:{site:'theme-apply'}}]}
      <<~HTML
      <div class="wrap"><div class="page-head"><div class="eyebrow">Themes</div><h1>Customize your theme</h1><p>Preview changes across all components. Your browser saves the six settings. Export the CSS to use both light and dark modes in your app.</p></div>
      <div class="theming">#{controls}<div class="theme-output"><div class="theme-demo">#{render(sample_card)}#{render(example('metric'))}</div>#{code('/* Live theme */','CSS')}</div></div>
      <section id="preferences" class="project-guide prose">
        <h2>Live theme preferences</h2>
        #{readme("Live theme preferences")}
      </section>
      <section id="project" class="project-guide">
        <div class="eyebrow">Project component</div>
        <h2>Drawing review board</h2>
        <p>Change the theme above. The board controls the lanes. BauplanUI renders each card, badge, button and dialog. Open the notes to check keyboard focus.</p>
        #{render(BauplanUI.example('revision_board'))}
        <p><a href="examples/revision_board.rb">Ruby</a> · <a href="examples/revision_board.css">CSS</a> · <a href="examples/revision_board.states.mjs">Open-state test</a></p>
        <p>Run <code>bauplan-ui tokens</code> for the properties below. Check project CSS with <a href="stylelint/README.md">Stylelint</a> and <a href="docs/COMPONENTS.md">preview your registrations</a> across themes, densities and widths.</p>
      </section>
      <section id="tokens" class="project-guide">
        <h2>Component tokens</h2>
        <p>Pair each status color with its matching surface. For example, use <code>--bpu-status-warning</code> on <code>--bpu-status-warning-surface</code>. Give chart marks visible labels. Use <code>--bpu-ink</code> on <code>--bpu-inset</code>.</p>
        <p>Read these properties inside <code>.bpu</code>. Use the theme settings to change their values. <a href="tokens.json">Download JSON</a></p>
        #{token_groups}
      </section></div>
      HTML
    end
    page('compositions.html','Compositions','Compositions') do
      groups={
        'Issue checklist'=>['card','Check off each task and see the drawing set status in the same card.',{ui:'card',title:'Issue checklist',description:'West studio · Planning set',children:[
          {ui:'split',children:[{ui:'text',text:'Planning review'},{ui:'badge',label:'In review',tone:'warning',dot:true}]},
          *['Confirm site dimensions','Upload final drawings','Approve material schedule'].map.with_index { |l,i| {ui:'checkbox',label:l,checked:i<2} }]}],
        'Project details'=>['card','Show the project image, team member and status together.',{ui:'card',media:example('artwork'),children:[{ui:'split',children:[example('person'),{ui:'badge',label:'Live',tone:'positive',dot:true}]}]}],
        'Preferences panel'=>['settings','Group related switches and segmented options in a settings panel.',{ui:'settings',title:'Workspace preferences',groups:[{ui:'card',children:[example('switch'),example('segments')]}]}],
        'Project invitation'=>['dialog','Open a dialog to enter an email address or cancel the invitation.',example('dialog')]
      }
      <<~HTML
      <div class="wrap"><div class="page-head"><div class="eyebrow">Recipes</div><h1>Compositions</h1><p>Copy the Ruby or JSON for each example. Open the studio demo to see the components working together.</p></div>
      <div class="cta">#{anchor('Open studio','studio.html','solid','arrow-up-right')}#{anchor('Write a recipe','docs.html#extend','outline','code-xml')}</div>
      <div class="guide-grid">#{groups.map { |name,(id,notes,node)| %(<section class="recipe"><h2>#{name}</h2><p>#{h notes}</p>#{sample(node,id)}</section>) }.join}</div></div>
      HTML
    end
  end
end
