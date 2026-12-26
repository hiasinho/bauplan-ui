# frozen_string_literal: true
module Site
  # Re-render the catalog's actual nodes rather than maintaining a second
  # pagination implementation in JS. Only the documentation simulates a server.
  def pager_states(node)
    if node['mode'] == 'cursor' && node['next'] == '#preview'
      return %(<template data-page="next">#{render(node.except('next').merge('previous'=>'#preview','summary'=>'Older activity'))}</template><template data-page="prev">#{render(node)}</template>)
    end
    return unless node['mode'] == 'pages' && (node['href'] == '#preview-{page}' || node['action'] == 'takes#page') && !node['disabled']
    # The million-page demo needs two edges and one movable middle window.
    total = node['pages']
    states = total <= 24 ? (1..total) : [*(1..7), node['page'], *((total-6)..total)]
    states.map do |number|
      state = node.merge('page'=>number)
      if node['action'] == 'takes#page'
        state['summary'] = "Takes #{10*number-9}–#{[10*number,48].min} of 48"
      elsif node['summary'] == 'Tracks 126–150 of 594'
        state['summary'] = "Tracks #{25*number-24}–#{[25*number,594].min} of 594"
      end
      %(<template data-page="#{number}"#{' data-middle' if total > 24 && number == node['page']} data-summary="#{h state['summary']}">#{render(state)}</template>)
    end.join
  end

  def action_guide
    page('actions.html','Actions','Docs') do
      <<~HTML
      <article id="preview" class="wrap guide prose"><div class="page-head"><div class="eyebrow">Rails · Hotwire</div><h1>Connect actions</h1><p>Choose what a click means: go somewhere, run a controller method, or send a request. The same fields work on individual controls and on items inside a component.</p></div>
      <nav class="guide-nav"><a href="#navigate">Navigate</a><a href="#run">Stimulus</a><a href="#change">Mutations</a><a href="#rows">Rows</a><a href="#events">Events</a></nav>
      <h2 id="navigate">Navigate with href</h2><p>Use a link for inline text or a button for emphasis. Both render anchors. Breadcrumb items without a destination render as text. Use frame to target a Turbo Frame, or target: "_blank" to open a new tab.</p>
      #{code(%(<%= timbre(ui: :breadcrumb, items: [\n  { label: "Projects", href: projects_path },\n  { label: @project.name, href: project_path(@project) },\n  { label: "Settings" }\n]) %>\n\n<%= timbre(ui: :button, label: "Edit",\n           href: edit_project_path(@project), frame: "editor") %>),'ERB')}
      <h2 id="run">Run a Stimulus action</h2><p>Mount the controller on the component or an ancestor. Timbre expands action to a click binding. Pass string values in params; Stimulus decodes them into event.params. The preview below simulates the handler locally.</p>
      #{sample({ui:'button',label:'Play preview',icon:'play',variant:'primary',data:{controller:'player'},action:'player#play',params:{'track-id'=>'42'}},'button')}
      #{code(%(import { Controller } from "@hotwired/stimulus"\n\nexport default class extends Controller {\n  play({ params }) {\n    document.getElementById(`track-${params.trackId}`).play()\n  }\n}),'app/javascript/controllers/player_controller.js')}
      <p>Use raw data: { action: "change-&gt;filters#apply" } for other DOM events, not alongside action. Inputs, tabs, disclosures, overlay openers and other internal controls retain their built-in behavior. Attach listeners instead of replacing their semantics.</p>
      <h2 id="change">Send a request</h2><p>Try this example. The docs intercept the request after confirmation and never contact an app.</p>
      #{sample({ui:'button',label:'Delete track',icon:'trash',variant:'danger',href:'/tracks/42',method:'delete',confirm:'Delete this track?'},'button')}
      <p>Use a root-relative path for POST, PUT, PATCH or DELETE. Include <code>&lt;%= csrf_meta_tags %&gt;</code> in your Rails layout. With timbre.js the button submits a temporary POST form outside any enclosing form, with Rails’ method override and CSRF token. Turbo can handle the submission or a targeted frame. Without JS the button does nothing, never a GET. Use a standard <a href="docs.html#forms">timbre_form</a> and type: :submit for progressive enhancement or to send field values.</p>
      <p>To use your own confirmation UI, set <code>window.Timbre.config.confirm</code> after loading timbre.js. The handler receives (message, form, submitter) and returns a boolean or a promise. Without a handler, Timbre tries Turbo.config.forms.confirm and then the browser prompt. An error is never consent.</p>
      <p>For navigation, omit method or pass get. Do not mix href with action. Use confirm only on non-GET requests. The <a href="components/alert-dialog.html">alert dialog</a> uses confirm as its button <em>label</em>. Set accept: { href: "/tracks/42", method: :delete } for a styled confirmation instead of a browser prompt.</p>
      <h2 id="rows">Keep secondary controls independent</h2><p>Give an interactive card a title or label. For index, table and data table, replace a row array with a record containing cells, a label, and a destination. Each primary action is a separate keyboard stop. Clicking a nested control never runs the row action.</p>
      #{sample(CATALOG['index']['variants']['Row actions'],'index')}
      <h2>Server pagination</h2><p>Use table or index with a Rails GET form and <a href="components/pagination.html">pagination</a> for large collections. Keep the current filters in the path. For a small loaded collection, use data table for client-side filtering and sorting.</p>
      #{code(%(<%= timbre(ui: :pagination, mode: :pages, page: @page,\n  pages: @total_pages, frame: "results",\n  href: tracks_path(q: params[:q], page: "{page}")) %>),'ERB')}
      <h2 id="events">Listen for changes</h2><p>These events bubble. Use event.detail for the payload. On cancelable events, preventDefault stops the built-in close or navigation, and the target action.</p>
      #{Timbre::EVENTS.map { |name,spec| "<p><code>#{h name}</code> · #{h spec[:sources].join(', ')}#{spec[:cancelable] ? ' · cancelable' : ''}#{spec[:detail] && !spec[:detail].empty? ? ' · '+h(Array(spec[:detail]).join(', ')) : ''}</p>" }.join}
      <p>After replacing a frame, move focus to the results heading or the next available item if the old control is gone. Keep IDs stable for morphs. Only use interaction trees from trusted app code.</p>
      </article>
      HTML
    end
  end

  def icons_guide
    page('icons.html','Icons','Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">#{Timbre::ICONS.size} icons · SVG</div><h1>Icons</h1><p>Choose a bundled <a href="https://lucide.dev/">Lucide</a> icon to copy its name. Use it as the icon or trailing property. Give icon-only buttons a meaningful label.</p></div>
      #{code('{ ui: :button, label: "Add track", icon: "plus", variant: :primary }')}
      <div class="filter">#{render(ui:'field',label:'Filter icons',type:'search',icon:'search',placeholder:'Search by name…',id:'icon-search')}</div>
      <div class="icon-grid">#{Timbre::ICONS.keys.sort.map { |name| %(<button data-glyph="#{name}" title="Copy #{name}" type="button">#{icon(name)}<span>#{name}</span></button>) }.join}</div><p id="no-icons" hidden>No matching icons.</p></article>
      HTML
    end
  end
end
