# frozen_string_literal: true
require 'action_view'
require 'action_view/helpers'
require 'active_model'

module Site
  # Run an actual Rails builder at build time. The static demo uses a dialog-method
  # form and explicit fields_for scope so there is no endpoint or authenticity token.
  class DemoProject
    include ActiveModel::Model
    attr_accessor :name, :status, :public, :tag_ids
    validates :name, presence: true
  end

  def project_preview
    project = DemoProject.new(name: 'West studio', status: 'draft', public: true, tag_ids: ['3'])
    view = ActionView::Base.with_empty_template_cache.empty
    view.render(inline: <<~ERB, locals: {project: project})
      <form method="dialog" id="project-preview" class="bpu-stack" data-gap="md" aria-label="Edit project">
        <%= fields_for :project, project, builder: BauplanUI::FormBuilder do |f| %>
          <%= f.input :name, label: 'Project name', icon: "layers" %>
          <%= f.select :status, options: %w[draft approved issued] %>
          <%= f.multi_select :tag_ids, label: 'Disciplines', options: [
            {label: 'Architecture', value: '3'}, {label: 'Interiors', value: '6'}, {label: 'Landscape', value: '8'}] %>
          <%= f.switch :public, label: 'Public project' %>
          <%= f.submit 'Preview submission', variant: :primary %>
        <% end %>
      </form>
    ERB
  end

  # These are ordinary Rails tag helpers. The two London options deliberately
  # share a value; the live example changes styling, never the controls.
  def native_preview
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    view.render(inline: <<~ERB)
      <%= bauplan_ui ui: :card, title: "Site visit", scope: "visit",
            actions: [{ui: :switch, id: "field-style", label: "Style fields", checked: true}] do %>
        <form id="visit-preview" method="dialog" data-bpu-fields aria-label="Site visit">
          <%= bauplan_ui ui: :grid, columns: 2, min_cell: :compact, scope: "visit-fields" do %>
            <div>
              <%= label_tag "visit_name", "Site name" %>
              <%= text_field_tag "visit[name]", "West studio" %>
            </div>
            <div>
              <%= label_tag "visit_zone", "Time zone" %>
              <%= select_tag "visit[zone]", options_for_select([
                ["London", "Europe/London"], ["Edinburgh", "Europe/London"], ["Tokyo", "Asia/Tokyo"]
              ]) %>
            </div>
          <% end %>
        </form>
        <output for="visit_zone" id="visit-value">Europe/London</output>
      <% end %>
    ERB
  end

  # Guide prose that already lives in the README, so it has one source.
  def readme(heading)
    body = File.read('README.md')[/^##+ #{Regexp.escape(heading)}\n(.*?)(?=^##+ |\z)/m, 1] or raise "README section missing: #{heading}"
    body.split(/^```(\w*)\n(.*?)^```$/m).each_slice(3).map do |text, lang, source|
      blocks = text.split(/\n{2,}|\n(?=- )/).map(&:strip).reject(&:empty?)
      prose = blocks.map do |block|
        html = h(block.delete_prefix('- ')).gsub(/`([^`]+)`/) { "<code>#{$1}</code>" }.gsub(/\*\*([^*]+)\*\*/) { "<strong>#{$1}</strong>" }
        html = html.gsub(/\[([^\]]+)\]\(([^)]+)\)/) { %(<a href="#{$2.start_with?('https:') ? $2 : "#{REPO}/blob/main/#{$2}"}">#{$1}</a>) }
        "<p>#{html}</p>"
      end.join
      prose + (source ? code(source, lang.upcase) : '')
    end.join
  end

  def form_guide
    page('forms.html', 'Rails forms', 'Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Rails · FormBuilder</div><h1>Rails forms</h1><p>Bind a control to a model attribute to display its value, label, hint and validation errors. Use the Rails form builder or describe the form in Ruby or JSON.</p></div>
      <nav class="guide-nav"><a href="#native">Native fields</a><a href="#builder">FormBuilder</a><a href="#tree">Agent trees</a><a href="#independent">Independent forms</a><a href="#steps">Multi-step forms</a><a href="#errors">Validation</a><a href="#nested">Associations</a><a href="#uploads">Uploads</a><a href="#turbo">Turbo</a><a href="#drafts">Drafts</a></nav>
      <p>Planning a whole screen? Start with the <a href="#{PLAYBOOK}">application playbook</a>.</p>
      <h2>Try a submission</h2><p>Edit the project to see which parameters Rails would receive. This preview keeps your edits in the browser.</p>
      <section class="form-lab" aria-label="Form preview">#{project_preview}<div class="params" role="status" aria-live="polite">#{code('{}', 'params[:project]')}</div></section>
      <h2 id="native">Style ordinary Rails fields</h2>
      <p>Switch the styling on and off without replacing a field. Choose London or Edinburgh to see the same submitted time zone.</p>
      #{native_preview}
      #{readme('Style ordinary Rails fields')}
      <h2 id="builder">Use the Rails builder</h2><p><a href="docs.html#install">Install BauplanUI</a> and wrap the view in <code>.bpu</code>. You can keep your current default form builder. Rails supplies the route, method override, authenticity token and nested field names.</p>
      #{code(<<~ERB, 'app/views/projects/_form.html.erb')}
        <%= form_with model: @project, builder: BauplanUI::FormBuilder do |f| %>
          <%= bauplan_ui ui: :stack do %>
            <%= f.error_summary focus: true %>
            <%= f.input :name %>
            <%= f.textarea :description, rows: 4 %>
            <%= f.select :status, options: Project.statuses.keys %>
            <%= f.multi_select :tag_ids, options: @tags %>
            <%= f.switch :public %>
            <%= f.file_upload :cover, accept: "image/*" %>
            <%= f.submit "Save project", variant: :primary %>
          <% end %>
        <% end %>
      ERB
      <p>Pass <code>options:</code> to render a BauplanUI select. Rails still handles positional choices, <code>f.text_area</code> and <code>f.check_box</code>. Inside a form, use <code>f.bauplan_ui(tree)</code> to render more bound fields without nesting forms.</p>
      <h2 id="tree">Describe the form as data</h2><p>Include <code>BauplanUI::Helper</code> in <code>ApplicationHelper</code>. Pass a Ruby hash or parsed JSON to <code>bauplan_ui_form</code>. Set <code>attribute</code> instead of <code>name</code> to bind each control. Choose records and permitted options in your app. Never accept a component tree from the client.</p>
      #{code(<<~ERB, 'ERB')}
        <%= bauplan_ui_form({
          ui: :card, title: "Edit project",
          children: [
            { ui: :error_summary, focus: true },
            { ui: :input, attribute: :name },
            { ui: :select, attribute: :status, options: Project.statuses.keys },
            { ui: :multi_select, attribute: :tag_ids, options: @tags },
            { ui: :switch, attribute: :public }
          ],
          footer: [{ ui: :button, type: :submit, label: "Save", variant: :primary }]
        }, model: @project) %>
      ERB
      <p>Use <code>form_scope:</code> to change the Rails parameter root, <code>namespace:</code> to distinguish two copies of a form, and <code>scope:</code> for generated BauplanUI fragment IDs. Explicitly named, unbound nodes still work. See the <a href="contract.json">form_binding contract</a> for every supported control.</p>
      <h2 id="independent">Independent forms and dependent fields</h2>
      #{readme('Independent forms and dependent fields')}
      <p>Try them: <a href="components/form.html">form</a> · <a href="components/conditional.html">conditional</a>.</p>
      <h3 id="choices">Reveal fields from a choice</h3>
      <p>Give a <code>radio_group</code> an ID and use it as the <code>source</code>. <code>equals</code> matches the value of the selected radio.</p>
      #{sample(CATALOG['conditional']['variants'].fetch('Match a radio choice'),'conditional')}
      <p>To let people clear a selection, include an option with <code>value: ""</code> and a visible label.</p>
      #{sample(CATALOG['native_select']['variants'].fetch('Optional site lead'),'native_select')}
      <h3 id="hidden">Hide without disabling</h3>
      <p><code>stack</code>, <code>split</code>, <code>cluster</code>, <code>grid</code> and <code>text</code> accept <code>hidden: true</code>. It only changes visibility: fields inside a hidden layout still submit. Use <code>conditional</code> when inactive fields should be left out. A message that your controller fills later can start with <code>text: ""</code>.</p>
      #{code(<<~ERB, 'ERB')}
        <%= bauplan_ui(ui: :stack, data: {controller: "visit"}, children: [
          {ui: :stack, hidden: true, data: {"visit-target" => "details"}, children: [
            {ui: :input, label: "Gate code", name: "visit[gate_code]"}
          ]},
          {ui: :text, text: "", hidden: true, data: {"visit-target" => "status"}}
        ]) %>
      ERB
      <h2 id="steps">Multi-step forms</h2>
      #{readme('Multi-step forms')}
      <p><a href="components/form-steps.html">Try the steps in a form</a></p>
      <h2 id="errors">Validation and translations</h2><p>BauplanUI marks fields as required when the model has an unconditional presence validator. Use <code>required: false</code> to remove the browser check. Always validate on the server. If validation fails, render the same object so users can see their entries and errors. BauplanUI leaves password and file inputs blank.</p>
      <p>Inline errors omit the attribute name. The optional summary uses full messages and links to Rails field IDs. Text inputs show the rejected value before type casting when the model exposes it. When overriding an ID, pass a corresponding mapping such as <code>f.error_summary fields: { name: "custom_name" }</code>. Use a summary inside each nested builder for child errors.</p>
      #{code(<<~YAML, 'config/locales/en.yml')}
        en:
          helpers:
            label:
              project:
                name: Project name
            hint:
              project:
                name: Use the title as printed on the drawing set.
            submit:
              project:
                update: Save project
          bauplan_ui:
            error_summary: Check the following fields
      YAML
      <p>BauplanUI uses the labels and hints you supply. If a label has no translation, BauplanUI calls <code>human_attribute_name</code>. Call <code>f.submit</code> without a caption to use the Rails translation for create or update.</p>
      <h2 id="nested">Associations and nested records</h2><p>Pass an authorized collection to <code>options:</code>. For records without a name, supply <code>label_method: :title</code>. Use <code>f.select :owner_id, options: @owners</code> for a single relationship and <code>f.multi_select :tag_ids, options: @tags</code> for many. Check submitted IDs against the same authorization scope.</p>
      <p>Load the options on both GET and failed PATCH requests. For example, scope tags to the current account and permit only IDs from that scope.</p>
      #{code('before_action(only: %i[edit update]) { @tags = current_account.tags.order(:name) }', 'ProjectsController')}
      #{code(<<~RUBY, 'app/models/project.rb')}
        class Project < ApplicationRecord
          has_many :rooms, inverse_of: :project
          accepts_nested_attributes_for :rooms, allow_destroy: true
          has_one_attached :cover
          validates :name, presence: true
        end
      RUBY
      <p>Build a child in the controller for each blank row you need. Rails generates indexed names and preserves the IDs of existing children. Permit only the fields you expect.</p>
      #{code(<<~ERB, 'Inside form_with')}
        <%= f.fields_for :rooms do |room| %>
          <%= room.input :title %>
          <%= room.checkbox :_destroy, label: "Remove room" %>
        <% end %>
      ERB
      #{code(<<~JSON, 'Equivalent child template · JSON')}
        { "ui": "fields_for", "association": "rooms", "children": [
          { "ui": "input", "attribute": "title" },
          { "ui": "checkbox", "attribute": "_destroy", "label": "Remove room" }
        ] }
      JSON
      #{code(<<~RUBY, 'Strong parameters')}
        def project_params
          params.require(:project).permit(:name, :description, :status, :public,
            :cover, tag_ids: [], rooms_attributes: [:id, :title, :_destroy])
        end
      RUBY
      <p>A multi-select submits a blank value first so users can clear every choice. Active Record ignores it when assigning association IDs. Remove blank entries yourself for plain arrays.</p>
      <h2 id="uploads">Active Storage</h2><p>Use <code>f.file_upload :cover</code> for a multipart upload. BauplanUI detects <code>has_many_attached</code>. Permit an array for that attribute, such as <code>drawings: []</code>. The <code>accept</code> filter only affects the file picker. Validate file types and sizes on the server.</p>
      #{code("import * as ActiveStorage from \"@rails/activestorage\"\nActiveStorage.start()", 'For direct uploads · application.js')}
      #{code('<%= f.file_upload :cover, direct_upload: true, accept: "image/*" %>', 'ERB')}
      <p>For direct uploads, install Active Storage and load its JavaScript once. After a validation error, a signed ID lets the user keep a stored file. If a file never reached storage, the user must select it again. Your app must authorize attachments and remove abandoned blobs.</p>
      <h2 id="turbo">Turbo Frames and Streams</h2><p>Render the form in a frame with a stable ID. A failed submit should return the same frame and a 422 status. A 303 updates only the matching frame. Send Turbo Stream updates for changes outside it, such as a new name in a list. Keep <code>csrf_meta_tags</code> in the layout and load Turbo and bauplan-ui.js once.</p>
      #{code(<<~ERB, 'app/views/projects/edit.html.erb')}
        <%= turbo_frame_tag "project_editor" do %>
          <%= render "form" %>
        <% end %>
      ERB
      #{code(<<~RUBY, 'ProjectsController#update')}
        if @project.update(project_params)
          respond_to do |format|
            format.html { redirect_to edit_project_path(@project), status: :see_other }
            format.turbo_stream do
              render turbo_stream: turbo_stream.update("project_editor", partial: "projects/form")
            end
          end
        else
          render :edit, formats: [:html], status: 422
        end
      RUBY
      <h2 id="drafts">Turbo drafts</h2>
      #{readme('Turbo drafts')}
      <h2>Open an editor from the server</h2>
      <p>Return a sheet, dialog or drawer with <code>open: true</code> instead of a local trigger. If validation fails, return status 422 and render the same frame with the invalid object and <code>open: true</code>. Only return the sheet for a frame request. For a direct URL or a browser without JavaScript, render a regular edit form and a link back. After a successful frame save, replace the changed row, clear the editor and return focus to the edit link.</p>
      #{code(<<~ERB, 'Inside a Turbo Frame')}
        <%= bauplan_ui_form({
          ui: :sheet, open: true, title: "Edit project",
          children: [{ui: :error_summary},
                     {ui: :input, attribute: :name, autofocus: true}],
          footer: [{ui: :button, label: "Save", type: :submit}]
        }, model: @project, scope: [:editor, @project]) %>
      ERB
      <p>BauplanUI calls <code>dom_id</code> to generate a scope for a record. If two frames show the same record, give each scope a different prefix. Use <code>namespace:</code> for duplicate forms. Give controls that move between renders explicit IDs.</p><p>Use a <a href="components/hidden-field.html">hidden field</a> to submit a scalar attribute. Set <code>formaction</code> on a submit button to send the form to another local path with the same HTTP method. For native submissions, Rails per-form tokens cover only the original action. Use separate forms or pass <code>authenticity_token: form_authenticity_token</code> to the form helper.</p>
      <p>To submit into a different frame, pass <code>data: { turbo_frame: "editor" }</code> to form_with or bauplan_ui_form. For a runnable SQLite, Active Storage and Turbo example, see the <a href="#{REPO}/tree/main/test/rails">Rails integration fixture</a>.</p>
      </article>
      HTML
    end
  end
end
