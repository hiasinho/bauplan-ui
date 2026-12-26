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
    project = DemoProject.new(name: 'Blue Meridian', status: 'draft', public: true, tag_ids: ['3'])
    view = ActionView::Base.with_empty_template_cache.empty
    view.render(inline: <<~ERB, locals: {project: project})
      <form method="dialog" id="project-preview" class="tmb-stack" data-gap="md" aria-label="Edit project">
        <%= fields_for :project, project, builder: Timbre::FormBuilder do |f| %>
          <%= f.input :name, label: 'Project name', icon: "file-music" %>
          <%= f.select :status, options: %w[draft mastered published] %>
          <%= f.multi_select :tag_ids, label: 'Genres', options: [
            {label: 'Ambient', value: '3'}, {label: 'House', value: '6'}, {label: 'Jazz', value: '8'}] %>
          <%= f.switch :public, label: 'Public project' %>
          <%= f.submit 'Preview submission', variant: :primary %>
        <% end %>
      </form>
    ERB
  end

  def form_guide
    page('forms.html', 'Rails forms', 'Docs') do
      <<~HTML
      <article class="wrap guide prose"><div class="page-head"><div class="eyebrow">Rails · FormBuilder</div><h1>Rails forms</h1><p>Bind a field to a model attribute. Rails handles the request. Timbre renders the control, its label, hints and validation errors.</p></div>
      <nav class="guide-nav"><a href="#builder">FormBuilder</a><a href="#tree">Agent trees</a><a href="#errors">Validation</a><a href="#nested">Associations</a><a href="#uploads">Uploads</a><a href="#turbo">Turbo</a></nav>
      <h2>Try a submission</h2><p>Edit this project and preview the parameters Rails receives. The browser keeps your edits on this page.</p>
      <section class="form-lab" aria-label="Form preview">#{project_preview}<div class="params" role="status" aria-live="polite">#{code('{}', 'params[:project]')}</div></section>
      <h2 id="builder">Use the Rails builder</h2><p><a href="docs.html#install">Install Timbre</a> and wrap the view in <code>.tmb</code>. No initializer or global builder change is needed. Rails supplies the route, method override, authenticity token and nested field names.</p>
      #{code(<<~ERB, 'app/views/projects/_form.html.erb')}
        <%= form_with model: @project, builder: Timbre::FormBuilder,
                      class: "tmb-stack" do |f| %>
          <%= f.error_summary focus: true %>
          <%= f.input :name %>
          <%= f.textarea :description, rows: 4 %>
          <%= f.select :status, options: Project.statuses.keys %>
          <%= f.multi_select :tag_ids, options: @tags %>
          <%= f.switch :public %>
          <%= f.file_upload :cover, accept: "image/*" %>
          <%= f.submit "Save project", variant: :primary %>
        <% end %>
      ERB
      <p>Use <code>options:</code> for a Timbre select. Positional choices, <code>f.text_area</code>, <code>f.check_box</code> and ordinary Rails helpers still work. Use <code>f.timbre(tree)</code> for a bound subtree in an existing builder. Never nest forms.</p>
      <h2 id="tree">Describe the form as data</h2><p>Include <code>Timbre::Helper</code> in ApplicationHelper. Use <code>attribute</code> instead of <code>name</code>. The helper accepts Ruby or parsed JSON. Resolve records and authorized choices in app code, never from client-provided component trees.</p>
      #{code(<<~ERB, 'ERB')}
        <%= timbre_form({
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
      <p>Use <code>form_scope:</code> to change the Rails parameter root, <code>namespace:</code> to distinguish two copies of a form, and <code>scope:</code> for generated Timbre fragment IDs. Explicitly named, unbound nodes still work. See the <a href="contract.json">form_binding contract</a> for every supported control.</p>
      <h2 id="errors">Validation and translations</h2><p>Presence validators without conditions can mark fields required. Set <code>required: false</code> to override the inference. Always validate on the server. Render the same invalid object on failure so errors and attempted values survive. Password and file inputs are never prefilled.</p>
      <p>Errors appear next to controls. The optional summary links to Rails field IDs. When overriding an ID, pass a corresponding mapping such as <code>f.error_summary fields: { name: "custom_name" }</code>. Use a summary inside each nested builder for child errors.</p>
      #{code(<<~YAML, 'config/locales/en.yml')}
        en:
          helpers:
            label:
              project:
                name: Project name
            hint:
              project:
                name: Use the title as printed on the sleeve.
            submit:
              project:
                update: Save project
          timbre:
            error_summary: Check the following fields
      YAML
      <p>Explicit labels and hints take precedence. For model translations, Rails’ <code>human_attribute_name</code> is the fallback. Call <code>f.submit</code> without a caption to use Rails’ create or update translation.</p>
      <h2 id="nested">Associations and nested records</h2><p>Pass an authorized collection to <code>options:</code>. For records without a name, supply <code>label_method: :title</code>. Use <code>f.select :owner_id, options: @owners</code> for a single relationship and <code>f.multi_select :tag_ids, options: @tags</code> for many. Check submitted IDs against the same authorization scope.</p>
      <p>Load the options on both GET and failed PATCH requests. For example, scope tags to the current account and permit only IDs from that scope.</p>
      #{code('before_action(only: %i[edit update]) { @tags = current_account.tags.order(:name) }', 'ProjectsController')}
      #{code(<<~RUBY, 'app/models/project.rb')}
        class Project < ApplicationRecord
          has_many :tracks, inverse_of: :project
          accepts_nested_attributes_for :tracks, allow_destroy: true
          has_one_attached :cover
          validates :name, presence: true
        end
      RUBY
      <p>Build a child in the controller for each blank row you need. Rails generates indexed names and preserves the IDs of existing children. Permit only the fields you expect.</p>
      #{code(<<~ERB, 'Inside form_with')}
        <%= f.fields_for :tracks do |track| %>
          <%= track.input :title %>
          <%= track.checkbox :_destroy, label: "Remove track" %>
        <% end %>
      ERB
      #{code(<<~JSON, 'Equivalent child template · JSON')}
        { "ui": "fields_for", "association": "tracks", "children": [
          { "ui": "input", "attribute": "title" },
          { "ui": "checkbox", "attribute": "_destroy", "label": "Remove track" }
        ] }
      JSON
      #{code(<<~RUBY, 'Strong parameters')}
        def project_params
          params.require(:project).permit(:name, :description, :status, :public,
            :cover, tag_ids: [], tracks_attributes: [:id, :title, :_destroy])
        end
      RUBY
      <p>Multi-select posts an initial blank value so clearing the list reaches Rails. Active Record’s association ID writer ignores it. Strip blank entries yourself for plain arrays.</p>
      <h2 id="uploads">Active Storage</h2><p>Use <code>f.file_upload :cover</code> for a native multipart upload. Timbre also detects <code>has_many_attached</code>; permit the corresponding array, for example <code>stems: []</code>. Validate type and size on the server. A browser’s accept filter is only a hint.</p>
      #{code("import * as ActiveStorage from \"@rails/activestorage\"\nActiveStorage.start()", 'For direct uploads · application.js')}
      #{code('<%= f.file_upload :cover, direct_upload: true, accept: "image/*" %>', 'ERB')}
      <p>Install Active Storage and load its JavaScript once in the host app for direct uploads. A persisted blob can be kept by signed ID after a validation failure. A new multipart upload that never reached storage must be selected again. Authorize attachments and clean up abandoned blobs in your app.</p>
      <h2 id="turbo">Turbo Frames and Streams</h2><p>Render the form in a frame with a stable ID. A failed submit should return the same frame and a 422 status. On success, redirect with 303 or send a Turbo Stream replacing the form. Keep <code>csrf_meta_tags</code> in the layout and load Turbo and timbre.js once.</p>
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
      <h2>Open an editor from the server</h2>
      <p>Return a sheet, dialog or drawer with <code>open: true</code> instead of a local trigger. Render the same frame with the invalid object and open state on 422. Without JavaScript, the dialog remains visible but non-modal. Provide a normal navigation link back.</p>
      #{code(<<~ERB, 'Inside a Turbo Frame')}
        <%= timbre_form({
          ui: :sheet, open: true, title: "Edit project",
          children: [{ui: :error_summary},
                     {ui: :input, attribute: :name, autofocus: true}],
          footer: [{ui: :button, label: "Save", type: :submit}]
        }, model: @project, scope: [:editor, @project]) %>
      ERB
      <p>A record scope uses Rails dom_id. Prefix it per frame, especially when rendering the same record twice. For fields use Rails namespace to distinguish duplicate forms. Give controls that move between renders explicit IDs. A <a href="components/hidden-field.html">hidden field</a> can bind a scalar attribute. Set <code>formaction</code> on a submit button for a different local destination using the same HTTP method. For native submits, Rails per-form tokens only cover the original action. Use separate forms or pass <code>authenticity_token: form_authenticity_token</code> to the form helper.</p>
      <p>To submit into a different frame, pass <code>data: { turbo_frame: "editor" }</code> to form_with or timbre_form. For a runnable SQLite, Active Storage and Turbo example, see the <a href="#{REPO}/tree/main/test/rails">Rails integration fixture</a>.</p>
      </article>
      HTML
    end
  end
end
