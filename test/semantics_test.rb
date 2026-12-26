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
