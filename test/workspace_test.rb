# frozen_string_literal: true
require 'minitest/autorun'
require 'nokogiri'
require 'active_model'
require 'action_view'
require 'action_view/helpers'
require_relative '../lib/bauplan_ui'

class WorkspaceTest < Minitest::Test
  def fragment(tree) = Nokogiri::HTML5.fragment(BauplanUI.render(tree))
  def example(name) = BauplanUI.catalog.fetch(name).fetch('example')
  def view = ActionView::Base.with_empty_template_cache.empty.extend(BauplanUI::Helper)

  class Session
    include ActiveModel::Model
    attr_accessor :id, :title
    def persisted? = !!id
  end

  def test_typed_layout_contract
    field = {ui: :input, label: 'Artist'}
    body = {ui: :grid, columns: 6, min_cell: :compact, width: :wide, padding: :lg, children: [field]}
    page = {ui: :page, main: [body], aside: [{ui: :stack, label: 'Notes', indent: :sm, dividers: true,
      children: [{ui: :text, text: 'Today'}, {ui: :text, text: 'Tomorrow'}]}]}
    doc = fragment(page)
    assert_equal 1, doc.css('[data-columns="6"][data-bpu-min-cell=compact] input').size
    assert_equal 1, doc.css('[role=group][aria-label=Notes] > .bpu-divider').size
    assert_equal %w[input p p], doc.css('input,p').map(&:name)
    assert_equal 210, BauplanUI.contract('grid')[:components]['grid']['adaptive']['min_cell']['card']
    assert_empty BauplanUI.lint(page, document: true)
    [{width: '80vw'}, {min_cell: 122}, {columns: {lg: 2}}, {padding: -5}, {dividers: true}].each do |bad|
      err = assert_raises(BauplanUI::Invalid) { BauplanUI.render(body.merge(bad)) }
      assert_equal "$.#{bad.keys.first}", err.path
    end
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :page, main: []) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :columns, first: [page], second: [field]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :filter_bar, label: 'Filters', filters: [page]) }
  end

  def test_patterns_are_composable_and_only_page_mode_supplies_a_main_landmark
    tree = example('app_shell').merge('mode'=>'page', 'id'=>'workspace', 'main'=>[example('master_detail')])
    doc = fragment(tree)
    assert_equal 1, doc.css('#workspace main .bpu-columns').length
    assert_equal 1, doc.css('main').length
    assert_empty fragment(example('app_shell')).css('main')
    assert_equal '1:2', doc.at_css('.bpu-regions')['data-ratio']
    assert_equal '$.main[0].detail', BauplanUI.diagnose(tree.merge('main'=>[tree['main'].first.merge('detail'=>[])])).first[:path]
  end

  def test_rails_recipes_preserve_valid_empty_templates_but_reject_empty_input
    session = Session.new(id: 1, title: 'North')
    def session.tracks = []
    def session.tracks_attributes=(items)
      @tracks = items
    end
    shell = example('app_shell').merge('aside'=>[{ui: :error_summary}])
    nested = {ui: :master_detail, master: [{ui: :text, text: 'Tracks'}],
              detail: [{ui: :fields_for, association: :tracks, children: [{ui: :input, attribute: :title}]}]}
    render = ->(tree) { view.bauplan_ui_form(tree, model: session, url: '/sessions') }
    assert_includes render.call(shell), 'Studio navigation'
    assert_includes render.call(nested), 'Tracks'
    assert_raises(BauplanUI::Invalid) { render.call(shell.merge('aside'=>[])) }
    assert_raises(BauplanUI::Invalid) { render.call(nested.merge(detail: [])) }
    session.errors.add(:title, 'needs a name')
    assert_includes render.call(shell), 'needs a name'
  end

  def test_nonvisual_fields_are_not_sections
    hidden = example('hidden_field')
    doc = fragment(ui: :stack, dividers: true, children: [hidden, {ui: :text, text: 'One'}, hidden, {ui: :text, text: 'Two'}, hidden])
    assert_equal 1, doc.css('.bpu-divider').size
    assert_equal 3, doc.css('input[type=hidden]').size
    issues = BauplanUI.diagnose(ui: :button, type: :submit, label: 'Save', formaction: 'invalid')
    assert_equal [['invalid_value', '$.formaction']], issues.map { |i| i.values_at(:code, :path) }
  end

  def test_invalid_shell_diagnostics_refer_to_an_expanded_location
    broken = example('app_shell').merge('groups'=>[{'links'=>[{'label'=>'No destination'}]}])
    assert_equal '$>app_shell.groups[0].links[0]', BauplanUI.diagnose(broken).first[:path]
    lone = example('app_shell').merge('groups'=>[{'links'=>[{'label'=>'Home','icon'=>'library','href'=>'/','primary'=>true}]}])
    assert_equal '$>app_shell.groups', BauplanUI.diagnose(lone).first[:path]
  end

  def test_view_and_record_scopes_survive_independent_frame_refreshes
    session = Session.new(id: 19, title: 'North & South')
    tree = {ui: :field, label: 'Artist'}
    html = view.bauplan_ui(tree, scope: [:panel, session])
    assert_equal html, view.bauplan_ui(tree, scope: [:panel, session.dup])
    refute_equal html, view.bauplan_ui(tree, scope: [:modal, session])
    assert_includes view.bauplan_ui(tree, scope: session), 'bpu-workspace_test_session_19-1'
    dotted = view.bauplan_ui(tree, scope: Session.new(id: 'a.b'))
    assert_includes dotted, 'bpu-encoded-'
    refute_equal dotted, view.bauplan_ui(tree, scope: Session.new(id: 'a:b'))
    assert_raises(BauplanUI::Invalid) { view.bauplan_ui(tree, scope: ['invalid frame', session]) }
    assert_raises(BauplanUI::Invalid) { view.bauplan_ui(tree, scope: [:panel, session, 3]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(tree, scope: session) }
  end

  def test_trusted_leaf_gets_request_local_context_on_both_form_paths
    BauplanUI.register(:workspace_context_probe, kind: :content) do |_|
      span(id: next_id) { plain rails_view ? rails_view.controller_path : 'offline' }
    end
    node = {ui: :workspace_context_probe}
    host = view
    def host.controller_path = 'projects & people'
    record = Session.new(id: 14, title: 'Overture')
    tree = {ui: :app_shell, brand: {title: 'Studio'}, label: 'Sessions', groups: [{links: [{label: 'All', href: '/'}]}],
      main: [{ui: :settings_layout, rows: [{title: 'Name', children: [node, {ui: :input, attribute: :title}]}]}]}
    inputs = [host.bauplan_ui(node, scope: [:edit, record]),
              host.bauplan_ui_form(tree, url: '/update', model: record, scope: [:edit, record]),
              host.form_with(url: '/update', model: record, builder: BauplanUI::FormBuilder) { |b| b.bauplan_ui(node, scope: [:edit, record]) }]
    inputs.each do |html|
      doc = Nokogiri::HTML5.fragment(html)
      assert_equal 'projects & people', doc.at_css('span[id^="bpu-edit_workspace_test_session_14-"]').text
    end
    assert_equal 'Overture', Nokogiri::HTML5.fragment(inputs[1]).at_css('input[name$="[title]"]')['value']
    assert_includes BauplanUI.render(node), 'offline'
  ensure
    BauplanUI.registry.delete('workspace_context_probe')
  end
end
