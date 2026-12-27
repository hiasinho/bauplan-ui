# frozen_string_literal: true
require 'minitest/autorun'
require 'active_model'
require 'nokogiri'
require_relative '../lib/bauplan_ui'
require 'action_view'
require 'action_view/helpers'

class FormBuilderTest < Minitest::Test
  class Take
    include ActiveModel::Model
    attr_accessor :id, :title, :cover
    def persisted? = !!id
    validates :title, presence: true
  end

  class Session
    include ActiveModel::Model
    attr_accessor :name, :notes, :public, :status, :genre_ids, :takes, :password
    validates :name, presence: true
    def takes_attributes=(values)
      self.takes = values.map { |attrs| Take.new(attrs) }
    end
  end

  def setup
    @view = ActionView::Base.with_empty_template_cache.empty
    @session = Session.new(name: '<demo>', public: true, genre_ids: [3], status: 'draft', password: 'not-rendered',
      takes: [Take.new(id: 7, title: '<original>'), Take.new])
    @session.takes.last.valid?
  end

  def erb(body)
    html = @view.render(inline: <<~ERB, locals: {record: @session})
      <%= form_with model: record, url: '/sessions', namespace: :main, builder: BauplanUI::FormBuilder do |f| %>
        #{body}
      <% end %>
    ERB
    Nokogiri::HTML5.fragment(html)
  end

  def tree(node, **options)
    @view.extend(BauplanUI::Helper)
    html = @view.bauplan_ui_form(node, model: @session, url: '/sessions', namespace: :main, **options)
    Nokogiri::HTML5.fragment(html)
  end

  def test_builder_needs_no_helper_and_preserves_rails_options
    doc = erb(<<~ERB)
      <%= f.error_summary %>
      <%= f.input :name, hint: 'Title' %>
      <%= f.input :password, type: :password %>
      <%= f.textarea :notes %>
      <%= f.switch :public %>
      <%= f.select :status, options: %w[draft live] %>
      <%= f.multi_select :genre_ids, options: [{label: 'Jazz', value: '3'}] %>
      <%= f.submit 'Publish', variant: :primary %>
    ERB
    assert_empty doc.css('.bpu-error-summary')
    assert_equal '<demo>', doc.at_css('#main_form_builder_test_session_name[required]')['value']
    refute_includes doc.to_html, 'not-rendered'
    assert doc.at_css('textarea.bpu-textarea')
    assert doc.at_css('input[role=switch][checked]')
    assert doc.at_css('select option[selected][value=draft]')
    assert doc.at_css('input[name="form_builder_test_session[genre_ids][]"][value="3"][checked]')
    assert doc.at_css('button[type=submit][data-variant=primary][name=commit][value=Publish]')
  end

  def test_select_unavailable_label_is_never_interpreted_as_a_native_choice
    builder = BauplanUI::FormBuilder.new("session", @session, @view, {})
    field = builder.select(:status, **{"options" => ["live"], "unavailable_label" => "Archived"})
    assert_equal "Archived", Nokogiri::HTML5.fragment(field).at_css("option[value=draft][selected]").text
    [{unavailable_label: "Archived"}, {"unavailable_label" => "Archived"}].each do |props|
      [
        -> { builder.select(:status, **props) },
        -> { builder.select(:status, %w[live], **props) },
        -> { builder.select(:status, **props) { "Live" } }
      ].each do |render|
        error = assert_raises(BauplanUI::Invalid, &render)
        assert_equal "$.unavailable_label", error.path
        assert_includes error.message, "options:"
      end
    end
  end

  def test_rails_positional_and_standard_apis_remain_available
    doc = erb(<<~ERB)
      <%= f.select :status, [['Published', 'live']], {}, class: 'rails' %>
      <%= f.select :status do %><option>Option</option><% end %>
      <%= f.text_area :notes, rows: 8 %>
      <%= f.textarea :name, class: 'rails' %>
      <%= f.check_box :public, {}, 'yes', 'no' %>
      <%= f.submit 'Save', class: 'rails' %>
    ERB
    assert doc.at_css('select.rails option[value=live]')
    assert_equal 'Option', doc.css('select').last.text
    assert doc.at_css('textarea[rows="8"]')
    assert doc.at_css('textarea.rails')
    assert doc.at_css('input[type=checkbox][value=yes]')
    assert doc.at_css('input[type=submit].rails')
  end

  def test_erb_and_json_nested_capture_agree
    builder = erb(<<~ERB)
      <%= f.fields_for :takes do |t| %>
        <%= t.error_summary %>
        <%= t.input :title %>
        <%= t.file_upload :cover %>
      <% end %>
    ERB
    spec = {ui: 'stack', children: [{ui: 'fields_for', association: 'takes', children: [
      {ui: 'error_summary'}, {ui: 'input', attribute: 'title'}, {ui: 'file_upload', attribute: 'cover'}
    ]}]}
    [builder, tree(JSON.parse(spec.to_json))].each do |doc|
      assert doc.at_css('form[enctype="multipart/form-data"]')
      assert_equal ['7'], doc.css('input[type=hidden][name$="[id]"]').map { |i| i['value'] }
      assert_equal '<original>', doc.at_css('input[name="form_builder_test_session[takes_attributes][0][title]"]')['value']
      second = doc.at_css('input[name="form_builder_test_session[takes_attributes][1][title]"]')
      assert_equal 'true', second['aria-invalid']
      assert_equal "##{second['id']}", doc.at_css('.bpu-error-summary a')['href']
      assert_equal 2, doc.css('input[type=file]').length
      ids = doc.css('[id]').map { |n| n['id'] }
      assert_equal ids.uniq, ids
    end
  end

  def test_declarative_rails_scope_recipes_and_turbo
    BauplanUI.compose(:session_editor, kind: :group) do |_|
      {ui: :card, children: [{ui: :input, attribute: :name}, {ui: :switch, attribute: :public}]}
    end unless BauplanUI.registry.key?('session_editor')
    doc = tree({ui: :settings, title: 'Manage', groups: [{ui: :session_editor}]},
      scope: 'editor', form_scope: :clip, data: {turbo_frame: 'editor', turbo_stream: true})
    assert doc.at_css('form[data-turbo-frame=editor][data-turbo-stream]')
    assert_equal '<demo>', doc.at_css('#main_clip_name[name="clip[name]"]')['value']
    assert doc.at_css('#main_clip_public[checked]')
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :session_editor) }
  end

  def test_summary_with_custom_ids_and_general_errors
    @session.name = ''
    @session.valid?
    @session.errors.add(:base, 'Try again')
    doc = erb('<%= f.error_summary fields: {name: "custom"}, focus: true %><%= f.input :name, id: "custom" %>')
    assert_equal ['#custom'], doc.css('[role=alert][autofocus] a').map { |n| n['href'] }
    assert_equal 'Try again', doc.css('[role=alert] li').last.text
    assert doc.at_css('input#custom[aria-invalid=true]')
  end

  def test_empty_associations_and_successful_validation_leave_no_phantom_controls
    @session.takes = []
    [{ui: :fields_for, association: :takes, children: [{ui: :input, attribute: :title}]},
     {ui: :error_summary}].each do |template|
      doc = tree({ui: :fieldset, label: 'Details', children: [template]})
      assert doc.at_css('fieldset')
      assert_empty doc.css('fieldset input, fieldset [role=alert]')
    end
    assert_raises(BauplanUI::Invalid) { tree({ui: :fieldset, label: 'Empty', children: []}) }
  end

  def test_custom_uploads_and_explicit_multipart_policy
    BauplanUI.register(:custom_picker, kind: :control) do |_|
      input(type: 'file', name: 'document')
    end unless BauplanUI.registry.key?('custom_picker')
    assert tree({ui: :custom_picker}).at_css('form[enctype="multipart/form-data"]')
    refute tree({ui: :file_upload, attribute: :cover}, multipart: false).at_css('form[enctype]')
  end

  def test_submit_with_rails_turbo_data
    doc = erb('<%= f.submit data: {turbo_submits_with: "Saving…"} %>')
    assert_equal 'Saving…', doc.at_css('button[type=submit]')['data-turbo-submits-with']
  end

  def test_invalid_trees_fail_at_source
    bad = [ {ui: :button, attribute: :name}, {ui: :fields_for, association: :name, children: []},
            {ui: :input, attribute: :name, name: 'other'}, {ui: :input, attribute: :name, colur: 'red'} ]
    bad.each do |node|
      e = assert_raises(BauplanUI::Invalid) { tree(ui_tree(node)) }
      assert e.path.start_with?('$.children[0]'), e.message
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :input, attribute: :name) }
  end

  def ui_tree(node) = {ui: :stack, children: [node]}
end
