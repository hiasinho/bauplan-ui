# frozen_string_literal: true
module Site
  # Re-render the catalog's actual nodes rather than maintaining a second
  # pagination implementation in JS. Only the documentation simulates a server.
  def pager_states(node)
    if node['mode'] == 'cursor' && node['next'] == '#preview'
      return %(<template data-page="next">#{render(node.except('next').merge('previous'=>'#preview','summary'=>'Older activity'))}</template><template data-page="prev">#{render(node)}</template>)
    end
    return unless node['mode'] == 'pages' && (node['href'] == '#preview-{page}' || node['action'].to_s.end_with?('#page')) && !node['disabled']
    # The million-page demo needs two edges and one movable middle window.
    total = node['pages']
    states = total <= 24 ? (1..total) : [*(1..7), node['page'], *((total-6)..total)]
    # Read the noun, page size and count from the summary, e.g. "Sheets 11–20 of 48".
    noun, first, last, count = node['summary'].to_s.match(/\A(\D+) (\d+)–(\d+) of (\d+)\z/)&.captures
    size = node['page'] > 1 ? (first.to_i-1)/(node['page']-1) : last.to_i-first.to_i+1 if noun
    states.map do |number|
      state = node.merge('page'=>number)
      state['summary'] = "#{noun} #{size*(number-1)+1}–#{[size*number,count.to_i].min} of #{count}" if noun
      %(<template data-page="#{number}"#{' data-middle' if total > 24 && number == node['page']} data-summary="#{h state['summary']}">#{render(state)}</template>)
    end.join
  end

  def action_guide
    page('actions.html','Actions','Docs') do
      <<~HTML
      <article id="preview" class="wrap guide prose"><div class="page-head"><div class="eyebrow">Rails · Hotwire</div><h1>Connect actions</h1><p>Use <code>href</code> to navigate, <code>action</code> to call Stimulus or <code>href</code> with <code>method</code> to send a request. The same properties work on controls and on individual items such as menu entries.</p></div>
      <nav class="guide-nav"><a href="#navigate">Navigate</a><a href="#run">Stimulus</a><a href="#change">Mutations</a><a href="#rows">Rows</a><a href="#menus">Menus</a><a href="#events">Events</a></nav>
      <h2 id="navigate">Navigate with href</h2><p>With <code>href</code>, both links and buttons render as anchors. Choose a button for emphasis. Breadcrumbs without a destination render as text. Use <code>frame</code> to target a Turbo Frame or <code>target: "_blank"</code> to open a new tab.</p>
      #{code(%(<%= bauplan_ui(ui: :breadcrumb, items: [\n  { label: "Projects", href: projects_path },\n  { label: @project.name, href: project_path(@project) },\n  { label: "Settings" }\n]) %>\n\n<%= bauplan_ui(ui: :button, label: "Edit",\n           href: edit_project_path(@project), frame: "editor") %>),'ERB')}
      <h2 id="run">Run a Stimulus action</h2><p>Attach the controller to the component or one of its ancestors. BauplanUI binds <code>action</code> to a click. Pass strings in <code>params</code>. Stimulus decodes them into <code>event.params</code>. The example simulates the handler in your browser.</p>
      #{sample({ui:'button',label:'Open drawing',icon:'eye',variant:'primary',data:{controller:'viewer'},action:'viewer#open',params:{'drawing-id'=>'42'}},'button')}
      #{code(%(import { Controller } from "@hotwired/stimulus"\n\nexport default class extends Controller {\n  open({ params }) {\n    document.getElementById(`drawing-${params.drawingId}`).showModal()\n  }\n}),'app/javascript/controllers/viewer_controller.js')}
      <p>A GET link or button can keep its destination and run several Stimulus handlers in order. Set <code>data: {action: "click-&gt;draft#flush click-&gt;viewer#open"}</code>. Your handlers own cancellation and should leave modified clicks alone.</p>
      <p>For other events, use <code>data: { action: "change-&gt;filters#apply" }</code> instead of <code>action</code>. To respond to an input, tab, disclosure or dialog opener, listen for its events so the control keeps its built-in behavior.</p>
      <h2 id="change">Send a request</h2><p>Confirm the request to see what the button would send. This page intercepts the request before it reaches a server.</p>
      #{sample({ui:'button',label:'Delete drawing',icon:'trash',variant:'danger',href:'/drawings/42',method:'delete',confirm:'Delete this drawing?'},'button')}
      <p>Use a path that starts with <code>/</code> for POST, PUT, PATCH or DELETE. Include <code>&lt;%= csrf_meta_tags %&gt;</code> in your Rails layout. When you click the button, <code>bauplan-ui.js</code> submits a separate POST form with the Rails method override and CSRF token. Turbo can send the request and update a specific frame.</p><p>Without JavaScript the button sends no request. To submit field values or support browsers without JavaScript, use a <a href="forms.html#independent">form node</a> or <a href="docs.html#forms">bauplan_ui_form</a> with <code>type: :submit</code>.</p>
      <p>To customize confirmation, set <code>window.BauplanUI.config.confirm</code> after loading <code>bauplan-ui.js</code>. The handler receives <code>message</code>, <code>form</code> and <code>submitter</code>. Return a boolean or a promise. If the handler throws or the promise rejects, BauplanUI cancels the request. If you omit the handler, BauplanUI uses <code>Turbo.config.forms.confirm</code> when available and the browser prompt otherwise.</p>
      <p>For navigation, omit <code>method</code> or set it to <code>get</code>. Never combine <code>href</code> and <code>action</code>. Only ask for confirmation on requests that change data.</p><p>In an <a href="components/alert-dialog.html">alert dialog</a>, <code>confirm</code> sets the button label. Set <code>accept: { href: "/drawings/42", method: :delete }</code> to send the request when the user confirms.</p>
      <h2 id="rows">Keep secondary controls independent</h2><p>Give an interactive card a title or label. For <code>index</code>, <code>table</code> and <code>data_table</code>, replace the row array with a record that includes cells, a label and a destination. Press Tab to focus the row action. Clicking a control inside the row only runs that control.</p>
      #{sample(CATALOG['index']['variants']['Row actions'],'index')}
      <h2 id="menus">Connect a menu to Rails</h2>
      <p>Set <code>current: true</code> on a GET destination, or <code>form: "move-plan"</code> to submit an existing form by ID. Keep its hidden fields and CSRF token on the form. Use <code>popover_data</code> to catch toggle events on the menu itself.</p>
      <p>For native controls with separate open and close buttons, point <code>popover_target</code> at a <a href="components/popover-panel.html">popover_panel</a>. Let the browser handle light dismissal.</p>
      <p>Items in <code>dropdown_menu</code>, <code>context_menu</code> and <code>menubar</code> accept <code>data</code> for your controller. Set <code>checked</code> to make an item a checkbox. Space toggles it and keeps the menu open; Enter or a click toggles it and closes the menu. To open a dialog, set <code>dialog</code> to the ID of a separate <code>dialog</code> or <a href="components/alert-dialog.html">alert_dialog</a> node. For a destructive action, use the latter: Cancel gets focus first. Give users without JavaScript a link to a server confirmation page with a native form. Use <code>open: false</code> for a closed dialog without its own trigger.</p>
      #{sample(CATALOG['dropdown_menu']['variants'].fetch('Checkable items and a dialog'),'dropdown_menu')}
      <p>Selecting a checkbox item emits <code>bauplan-ui:select</code> with <code>value</code> and the proposed <code>checked</code> state. BauplanUI updates the item unless you cancel the event. It does not save the setting, so persist it in your app and render the stored value. An item with <code>dialog</code> cannot also have <code>checked</code>, <code>href</code>, <code>action</code> or <code>data: { action: … }</code>, and a checkbox item cannot have <code>href</code>.</p>
      <h2>Server pagination</h2><p>For large collections, use <code>table</code> or <code>index</code> with a Rails GET form and <a href="components/pagination.html">pagination</a>. Include the current filters in each page URL. If the browser already has all the records, use <code>data_table</code> to filter and sort them.</p>
      #{code(%(<%= bauplan_ui(ui: :pagination, mode: :pages, page: @page,\n  pages: @total_pages, frame: "results",\n  href: drawings_path(q: params[:q], page: "{page}")) %>),'ERB')}
      <h2 id="events">Listen for changes</h2><p>These events bubble. Read their values in <code>event.detail</code>. For cancelable events, call <code>preventDefault()</code> to stop the target action and keep the panel or page open.</p>
      #{BauplanUI::EVENTS.map { |name,spec| "<p><code>#{h name}</code> · #{h spec[:sources].join(', ')}#{spec[:cancelable] ? ' · cancelable' : ''}#{spec[:detail] && !spec[:detail].empty? ? ' · '+h(Array(spec[:detail]).join(', ')) : ''}</p>" }.join}
      <p>After replacing a frame, move focus to the results heading or the next available item if the old control is gone. Keep IDs stable for morphs. Only use interaction trees from trusted app code.</p>
      </article>
      HTML
    end
  end

  def icons_guide
    page('icons.html','Icons','Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">#{BauplanUI::ICONS.size} icons · SVG</div><h1>Icons</h1><p>Select a <a href="https://lucide.dev/">Lucide</a> icon to copy its name. Set <code>icon</code> or <code>trailing</code> to that name. Give icon-only buttons a label that describes the action.</p></div>
      #{code('{ ui: :button, label: "Add drawing", icon: "plus", variant: :primary }')}
      <p>Need a mark from your own drawing set? <a href="#custom">Register a project icon</a>.</p>
      <div class="filter">#{render(ui:'field',label:'Filter icons',type:'search',icon:'search',placeholder:'Search by name…',id:'icon-search')}</div>
      <div class="icon-grid">#{BauplanUI::ICONS.keys.sort.map { |name| %(<button data-glyph="#{name}" title="Copy #{name}" type="button">#{icon(name)}<span>#{name}</span></button>) }.join}</div><p id="no-icons" hidden>No matching icons.</p>
      <h2 id="custom">Add your own icons</h2><p>Call <code>BauplanUI.register_icon</code> once at boot with a kebab-case name and the SVG path data of a monochrome 24×24 glyph. Pass path data only, without an <code>&lt;svg&gt;</code> element. Then use the name like any other icon. Project icons do not appear in the list above.</p>
      #{code(File.read('examples/project_icon.rb'),'Ruby')}
      #{code('bin/bauplan-ui -r examples/project_icon.rb example section_reference','Terminal · source checkout')}</article>
      HTML
    end
  end
end
