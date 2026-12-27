# frozen_string_literal: true
require 'minitest/autorun'
require 'open3'
require_relative '../lib/bauplan_ui'

class SemanticsTest < Minitest::Test
  def cli(*args, input: '')
    out, err, status = Open3.capture3(RbConfig.ruby, 'bin/bauplan-ui', *args, stdin_data: input)
    assert_empty err
    [status.exitstatus, JSON.parse(out)]
  end

  def test_duplicate_sources_and_fragment_context
    tree = {ui: :stack, children: [
      {ui: :input, label: 'Title', id: 'release'},
      {ui: :input, label: 'Artist', id: 'release'},
      {ui: :error_summary, title: 'Errors', errors: [{field: 'absent', message: 'Missing'}]}
    ]}
    duplicate, link = BauplanUI.lint(tree)
    assert_equal ['duplicate_id', 'error', '$.children[1].id', '$.children[0].id', 'release'],
      duplicate.values_at(:code, :severity, :path, :related_path, :id)
    assert_equal ['missing_reference', 'warning', '$.children[2].errors[0].field', 'absent'],
      link.values_at(:code, :severity, :path, :id)
    assert_equal 'error', BauplanUI.lint(tree, document: true).last[:severity]
    tree[:children][1][:id] = 'absent'
    assert_empty BauplanUI.lint(tree, document: true)
  end

  def test_label_must_target_a_control_and_aria_idrefs_are_checked_individually
    tree = {ui: :stack, children: [
      {ui: :text, text: 'Not a field', id: 'note'},
      {ui: :label, text: 'Name', for: 'note'},
      {ui: :input, label: 'Name', aria: {labelledby: 'note absent'}}
    ]}
    problems = BauplanUI.lint(tree, document: true)
    assert_equal [['invalid_target', '$.children[1].for'], ['missing_reference', '$.children[2].aria.labelledby']],
      problems.map { |issue| issue.values_at(:code, :path) }
  end

  def dialog(id, **props) = {ui: :dialog, id: id, title: 'Edit', open: false, children: [{ui: :text, text: 'Body'}], **props}
  def opener = {ui: :button, label: 'More'}

  def test_menu_items_may_open_a_dialog_anywhere_in_the_tree
    item = {label: 'Edit', dialog: 'edit_room'}
    tree = {ui: :stack, children: [
      {ui: :dropdown_menu, trigger: opener, items: [item]},
      {ui: :context_menu, trigger: opener, items: [item]},
      {ui: :menubar, label: 'Rooms', menus: [{label: 'Room', items: [item]}]},
      dialog('edit_room')
    ]}
    assert_empty BauplanUI.lint(tree)
    assert_empty BauplanUI.lint(tree, document: true)
  end

  def test_missing_dialog_targets_report_the_item_path
    tree = {ui: :stack, children: [
      {ui: :dropdown_menu, trigger: opener, items: [{label: 'Stay'}, {label: 'Edit', dialog: 'absent'}]},
      {ui: :context_menu, trigger: opener, items: [{label: 'Off', dialog: 'absent', disabled: true},
                                                  {label: 'Edit', dialog: 'absent'}]},
      {ui: :menubar, label: 'Rooms', menus: [
        {label: 'File', items: [{label: 'New'}]},
        {label: 'Room', items: [{label: 'Open'}, {label: 'Edit', dialog: 'absent'}]}
      ]}
    ]}
    paths = %w[$.children[0].items[1].dialog $.children[1].items[1].dialog $.children[2].menus[1].items[1].dialog]
    fragment = BauplanUI.lint(tree)
    assert_equal paths.map { |path| ['missing_reference', 'warning', path, 'absent'] },
      fragment.map { |i| i.values_at(:code, :severity, :path, :id) }
    assert_equal %w[error error error], BauplanUI.lint(tree, document: true).map { |i| i[:severity] }
  end

  def test_only_a_dialog_wrapper_is_a_dialog_target
    others = [
      {ui: :text, id: 'text', text: 'Note'},
      {ui: :drawer, id: 'drawer', title: 'Side', open: false, children: [{ui: :text, text: 'Body'}]},
      {ui: :sheet, id: 'side', trigger: opener, title: 'Side', children: [{ui: :text, text: 'Body'}]}
    ]
    items = others.map { |node| {label: node[:id], dialog: node[:id]} }
    tree = {ui: :stack, children: [{ui: :menubar, label: 'Rooms', menus: [{label: 'Room', items: items}]}, *others]}
    problems = BauplanUI.lint(tree)
    assert_equal others.each_index.map { |i|
      ['invalid_target', 'error', "$.children[0].menus[0].items[#{i}].dialog", "$.children[#{i + 1}].id"]
    }, problems.map { |issue| issue.values_at(:code, :severity, :path, :related_path) }
  end

  def test_menu_can_target_an_alert_dialog_with_or_without_a_visible_trigger
    [{open: false}, {trigger: opener}].each do |props|
      tree = {ui: :stack, children: [
        {ui: :dropdown_menu, trigger: opener, items: [{label: 'Remove', dialog: 'alert'}]},
        {ui: :alert_dialog, id: 'alert', title: 'Sure?', description: 'Gone.', confirm: 'Remove', **props}
      ]}
      assert_empty BauplanUI.lint(tree, document: true)
    end
  end

  def test_recipes_can_own_dialog_items_and_targets
    BauplanUI.compose('room_menu_sample', kind: :action, required: {target: :id}) do |n|
      {ui: :dropdown_menu, trigger: {ui: :button, label: 'Room'}, items: [{label: 'Edit', dialog: n[:target]}]}
    end
    BauplanUI.compose('room_dialog_sample', kind: :action) do |_|
      {ui: :dialog, title: 'Edit', open: false, children: [{ui: :text, text: 'Body'}]}
    end
    menu = {ui: :room_menu_sample, target: 'edit_room'}
    assert_empty BauplanUI.lint({ui: :stack, children: [menu, {ui: :room_dialog_sample, id: 'edit_room'}]}, document: true)
    assert_equal [['missing_reference', '$.children[0]>room_menu_sample.items[0].dialog']],
      BauplanUI.lint({ui: :stack, children: [menu]}, document: true).map { |i| i.values_at(:code, :path) }
  ensure
    %w[room_menu_sample room_dialog_sample].each do |name|
      BauplanUI.registry.delete(name)
      BauplanUI.recipes.delete(name)
    end
  end

  def test_form_steps_need_an_owner_in_complete_documents
    steps = BauplanUI.catalog.fetch("form_steps").fetch("example")
    assert_empty BauplanUI.lint(steps)
    issue, = BauplanUI.lint(steps, document: true)
    assert_equal ["missing_form", "$.id", "error"], issue.values_at(:code, :path, :severity)
    html = BauplanUI.render(steps)
    assert_empty BauplanUI.lint_html(html, document: false)
    assert_equal ["missing_form"], BauplanUI.lint_html(html).map { |i| i[:code] }
    assert_empty BauplanUI.lint_html("<form>#{html}</form>")
  end

  def test_catalog_has_only_three_known_external_targets
    refs = []
    BauplanUI.catalog.each do |name, entry|
      {'main' => entry['example'], **entry.fetch('variants', {})}.each do |variant, node|
        BauplanUI.lint(node).each { |issue| refs << [name, variant, *issue.values_at(:code, :severity, :id)] }
      end
    end
    expected = %w[project_title project_discipline_ids project_cover].map do |id|
      ['error_summary', 'main', 'missing_reference', 'warning', id]
    end
    assert_equal expected, refs
  end

  def test_html_parser_repair_cannot_hide_invalid_nested_controls
    name = 'nested_controls_sample'
    BauplanUI.register(name, kind: :content) do |_|
      button { button { plain 'Nested button' } }
      a(href: '/') { a(href: '/next') { plain 'Nested link' } }
    end
    assert_equal %w[nested_control nested_control], BauplanUI.lint({ui: name}).map { |i| i[:code] }
  ensure
    BauplanUI.registry.delete(name)
    BauplanUI::View.remove_method(:"draw_#{name}")
  end

  def test_distinct_question_groups_must_not_share_a_submission_key
    question = {id: 'target', prompt: 'Where?', options: {'a' => 'Here'}}
    tree = {ui: 'stack', children: [{ui: 'questionnaire', title: 'Brief', questions: [question, question]}]}
    assert_equal '$.children[0].questions[1].id', BauplanUI.diagnose(tree).first[:path]
  end

  def test_bad_arguments_are_reported_without_backtraces
    assert_equal 'invalid_input', cli('lint', '.').last.dig('issues', 0, 'code')
    assert_equal 'invalid_json', cli('check', '--all', input: "\xff".b).last.dig('issues', 0, 'code')
    assert_equal 'missing_file', cli('-r', 'absent.rb', 'lint').last.dig('issues', 0, 'code')
    _, err, status = Open3.capture3(RbConfig.ruby, 'bin/bauplan-ui', 'check', 'examples/settings.json', 'ignored.json')
    assert_equal 1, status.exitstatus
    assert_equal false, JSON.parse(err)['valid']
  end

  def test_structured_cli_is_machine_readable_on_failure
    bad = {ui: 'stack', children: [{ui: 'buton'}, {ui: 'input', lable: 'Name'}]}.to_json
    status, result = cli('check', '--all', '-', input: bad)
    assert_equal 1, status
    assert_equal false, result['valid']
    assert_equal %w[missing_property unknown_component unknown_property], result['issues'].map { |i| i['code'] }.sort
    assert_equal 'invalid_json', cli('check', '--all', input: '{').last.dig('issues', 0, 'code')
    fragment = {ui: 'label', text: 'Title', for: 'external'}.to_json
    assert_equal 0, cli('lint', input: fragment).first
    assert_equal 1, cli('lint', '--document', input: fragment).first
    assert_equal [0, {'valid' => true, 'issues' => []}], cli('check', '--all', input: fragment)
    assert_equal BauplanUI.schema('input'), cli('schema', 'input').last
  end
end
