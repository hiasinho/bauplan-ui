# frozen_string_literal: true

require 'minitest/autorun'
require 'open3'
require 'tempfile'
require 'nokogiri'
require_relative '../lib/bauplan_ui'

class ConditionalLintTest < Minitest::Test
  RADIOS = {ui: :radio_group, id: 'source', label: 'Delivery', name: 'delivery',
            options: [{value: 'post', label: 'Post'}, {value: 'courier', label: 'Courier'}]}.freeze
  SELECT = {ui: :native_select, id: 'source', label: 'Room',
            options: [{value: 'north', label: 'North', group: 'Upstairs'},
                      {value: 'south', label: 'South', group: 'Upstairs'},
                      {value: 'yard', label: 'Yard'}]}.freeze
  LEGACY = {ui: :select, id: 'source', label: 'Phase', options: {'draft' => 'Draft', 'built' => 'Built'}}.freeze

  def condition(value, source: 'source') = {ui: :conditional, source: source, equals: value, children: [{ui: :text, text: 'More'}]}
  def tree(source, value) = {ui: :stack, children: [source, condition(value)]}

  def impossible(source, value, path: '$.children[1].equals')
    node = tree(source, value)
    BauplanUI.validate(node) # Structural checks and rendering still accept it.
    assert_empty BauplanUI.diagnose(node)
    warning, = issues = BauplanUI.lint(node)
    assert_equal [['impossible_condition', 'warning', path, 'source', '$.children[0].id']],
      issues.map { |i| i.values_at(:code, :severity, :path, :id, :related_path) }, value.inspect
    assert_equal [warning.merge(severity: 'error')], BauplanUI.lint(node, document: true)
    warning
  end

  def possible(source, *values)
    values.each do |value|
      assert_empty BauplanUI.lint(tree(source, value), document: true), "#{source[:ui]} #{value.inspect}"
    end
  end

  def test_radio_values_not_labels_answer_equals
    possible RADIOS, 'post', 'courier'
    %w[Post pickup].each { |value| impossible(RADIOS, value) }
    issue = impossible(RADIOS, '')
    assert_equal 'equals "" matches no option of "source".', issue[:message]
    assert_equal 'Use one of the option values: "post", "courier".', issue[:suggestion]
  end

  def test_grouped_native_select_and_legacy_select
    possible SELECT, 'north', 'south', 'yard'
    ['Upstairs', 'North', 'north ', ''].each { |value| impossible(SELECT, value) }
    possible LEGACY, 'draft', 'built'
    ['Draft', ''].each { |value| impossible(LEGACY, value) }
  end

  def test_blank_choices_from_an_option_or_a_placeholder
    blank = SELECT.merge(options: [{value: '', label: 'Any room'}, *SELECT[:options]])
    possible blank, ''
    possible blank.merge(value: ''), ''
    possible SELECT.merge(placeholder: 'Choose'), ''
    possible SELECT.merge(placeholder: 'Choose', required: true), ''
    possible SELECT.merge(placeholder: 'Choose', required: true, value: 'yard'), ''
    impossible(SELECT.merge(placeholder: 'Choose'), 'Choose')
  end

  def test_disabled_choices_can_be_selected_by_the_server
    radios = RADIOS.merge(options: [{value: 'post', label: 'Post', disabled: true}, {value: 'courier', label: 'Courier'}])
    possible radios, 'post'
    possible radios.merge(value: 'post'), 'post'
    possible radios.merge(disabled: true), 'post'
    rooms = SELECT.merge(options: [{value: 'north', label: 'North', disabled: true}, {value: 'yard', label: 'Yard'}])
    possible rooms, 'north'
    impossible(rooms, 'south')
    possible SELECT.merge(disabled: true), 'north'
    impossible(SELECT.merge(disabled: true), 'attic')
  end

  def test_values_compare_as_the_browser_parses_them
    values = ['a&amp;b', '<"x">', "two\r\nlines", ' padded ']
    source = RADIOS.merge(options: values.map { |v| {value: v, label: 'Choice'} })
    possible source, *values, "two\nlines"
    impossible(source, 'a&b')
    issue, = BauplanUI.lint(tree(source, "no\r\nsuch"))
    assert_equal '$.children[1].equals', issue[:path]
  end

  def test_unknown_or_script_managed_choices_are_left_alone
    empty = SELECT.merge(options: [])
    possible empty, 'later', ''
    possible empty.merge(placeholder: 'Loading'), 'later'
    possible empty.merge(disabled: true), 'later'
    possible SELECT.merge(options: [{value: 'x', label: 'Loading', disabled: true}]), 'later'
    [SELECT, LEGACY, RADIOS].each do |source|
      possible source.merge(data: {'controller' => 'rooms'}), 'later'
      possible source.merge(data: {'rooms-target' => 'choice'}), 'later'
      # Reacting to a change does not change the choices.
      impossible(source.merge(data: {'action' => 'rooms#pick'}), 'later')
    end
  end

  def test_free_text_and_missing_sources_are_not_judged
    [{ui: :input, label: 'T', suggestions: %w[a b]}, {ui: :textarea, label: 'T'}, {ui: :field, label: 'T'},
     {ui: :hidden_field, name: 't', value: 'a'}, {ui: :slider, label: 'T'}, {ui: :date_picker, label: 'T'},
     {ui: :input_group, label: 'T', prefix: '#'}, {ui: :input_otp, label: 'T'}].each do |control|
      possible control.merge(id: 'source'), 'anything'
    end
    external = {ui: :stack, children: [RADIOS, condition('anything', source: 'elsewhere')]}
    assert_empty BauplanUI.lint(external)
    assert_empty BauplanUI.lint(external, document: true)
  end

  def test_a_duplicated_source_reports_only_the_duplicate
    node = {ui: :stack, children: [RADIOS, RADIOS, condition('north')]}
    assert_equal %w[duplicate_id], BauplanUI.lint(node).map { |i| i[:code] }
  end

  def test_each_authored_condition_keeps_its_path_in_any_order
    node = {ui: :card, children: [
      condition('pickup'), condition('post'), RADIOS,
      {ui: :stack, children: [condition('yard', source: 'room'), condition('pickup'), condition('attic', source: 'room')]},
      SELECT.merge(id: 'room')
    ]}
    assert_equal [['$.children[0].equals', 'source'], ['$.children[3].children[1].equals', 'source'],
                  ['$.children[3].children[2].equals', 'room']],
      BauplanUI.lint(node, document: true).map { |i| i.values_at(:path, :id) }
  end

  RECIPES = <<~'RUBY'
    BauplanUI.compose(:courier_fields_lint, kind: :group, required: {when_value: :string}) do |n|
      {ui: :conditional, source: "source", equals: n[:when_value], children: [{ui: :text, text: "Slot"}]}
    end
    BauplanUI.compose(:delivery_choice_lint, kind: :group, required: {when_value: :string}) do |n|
      {ui: :fieldset, label: "Delivery", children: [
        {ui: :radio_group, id: "source", label: "Delivery", name: "delivery", options: [{value: "post", label: "Post"}]},
        {ui: :courier_fields_lint, when_value: n[:when_value]}
      ]}
    end
  RUBY

  def with_recipes
    Tempfile.create(['conditional_lint', '.rb']) do |file|
      file.write(RECIPES)
      file.close
      yield file.path
    end
  end

  def test_recipes_report_the_authored_path
    with_recipes do |path|
      load path
      node = {ui: :stack, children: [{ui: :delivery_choice_lint, when_value: 'courier'}]}
      issue, = BauplanUI.lint(node, document: true)
      assert_equal '$.children[0]>delivery_choice_lint.children[1]>courier_fields_lint.equals', issue[:path]
      assert_equal '$.children[0]>delivery_choice_lint.children[0].id', issue[:related_path]
      assert_empty BauplanUI.lint({ui: :delivery_choice_lint, when_value: 'post'}, document: true)
    end
  ensure
    %w[courier_fields_lint delivery_choice_lint].each do |name|
      BauplanUI.registry.delete(name)
      BauplanUI.recipes.delete(name)
    end
  end

  def cli(*args, input:)
    out, err, status = Open3.capture3(RbConfig.ruby, 'bin/bauplan-ui', *args, stdin_data: JSON.generate(input))
    assert_empty err
    [status.exitstatus, JSON.parse(out)]
  end

  def test_cli_warns_on_a_fragment_and_fails_a_document
    with_recipes do |path|
      node = {ui: 'delivery_choice_lint', when_value: 'courier'}
      status, result = cli('-r', path, 'lint', input: node)
      assert_equal [0, true, ['warning']], [status, result['valid'], result['issues'].map { |i| i['severity'] }]
      status, result = cli('-r', path, 'lint', '--document', input: node)
      assert_equal [1, false, ['impossible_condition']], [status, result['valid'], result['issues'].map { |i| i['code'] }]
      assert_equal '$>delivery_choice_lint.children[1]>courier_fields_lint.equals', result.dig('issues', 0, 'path')
      assert_equal [0, {'valid' => true, 'issues' => []}], cli('-r', path, 'check', '--all', input: node)
    end
  end

  def test_shipped_examples_have_no_impossible_condition
    BauplanUI.catalog.each do |name, entry|
      [entry['example'], *entry.fetch('variants', {}).values].each do |node|
        assert_empty BauplanUI.lint(node).select { |i| i[:code] == 'impossible_condition' }, name
      end
    end
    Dir['examples/*.json'].each do |file|
      assert_empty BauplanUI.lint(JSON.parse(File.read(file))).select { |i| i[:code] == 'impossible_condition' }, file
    end
  end
end
