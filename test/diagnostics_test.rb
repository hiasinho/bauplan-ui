# frozen_string_literal: true
require "minitest/autorun"
require_relative "../lib/bauplan_ui"
require_relative "../lib/bauplan_ui/diagnostics"

class DiagnosticsTest < Minitest::Test
  BauplanUI.compose :diagnostics_panel, kind: :group, required: {title: :text}, optional: {broken: :string},
    slots: {actions: [:action]} do |p|
    raise "boom" if p[:broken] == "raise"
    extra = {"node" => [{ui: :badge, label: ""}, {ui: :badge, label: "ok", tone: "loud"}], "rule" => [{ui: :link, label: "x"}]}
    next({ui: :text, text: "wrong kind"}) if p[:broken] == "kind"
    {ui: :card, title: p[:title], children: extra.fetch(p[:broken], []), footer: p[:actions] || []}
  end
  BauplanUI.compose(:diagnostics_loop, kind: :group) { {ui: :diagnostics_loop} }

  def issues(node) = BauplanUI.diagnose(node)
  def found(node) = issues(node).map { |i| [i[:code], i[:path]] }

  def test_catalog_is_clean
    BauplanUI.catalog.each do |name, entry|
      [entry["example"], *entry.fetch("variants", {}).values].each { |node| assert_empty issues(node), name }
    end
  end

  def test_collects_across_siblings_and_fields
    tree = {ui: "stack", gap: "huge", children: [
      {ui: "button", variant: "primry", wat: 1, colour: 2},
      {ui: "buton", label: "x"},
      "words",
      {ui: "grid", columns: "2", children: [{ui: "badge", label: " ", tone: "loud"}]}
    ]}
    assert_equal [
      ["invalid_value", "$.gap"],
      ["unknown_property", "$.children[0].wat"], ["unknown_property", "$.children[0].colour"],
      ["missing_property", "$.children[0].label"], ["invalid_value", "$.children[0].variant"],
      ["unknown_component", "$.children[1].ui"], ["invalid_value", "$.children[2]"],
      ["invalid_value", "$.children[3].children[0].label"], ["invalid_value", "$.children[3].children[0].tone"]
    ].sort, found(tree).sort
    variant = issues(tree).find { |i| i[:path].end_with?("variant") }
    assert_equal 'Use "primary".', variant[:suggestion]
    assert_equal "error", variant[:severity]
  end

  def test_first_failure_of_the_engine_is_reported_with_the_same_message
    [{ui: "button"}, {ui: "button", label: "x", size: "xl"}, {ui: "card", footer: [{ui: "text", text: "x"}]}, {}, nil, 3, {1 => 2},
     {ui: "link", label: "x"}, {ui: "stack", children: [{ui: "link", label: "x"}]}].each do |node|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node.nil? ? "" : node) }
      assert_includes issues(node).map { |i| [i[:path], i[:message]] }, [error.path, error.detail]
    end
  end

  def test_nested_records
    tree = {ui: "error_summary", title: "x", errors: [{message: ""}, {field: "a b", messag: "x"}]}
    assert_equal [["invalid_value", "$.errors[0].message"], ["unknown_property", "$.errors[1].messag"],
                  ["missing_property", "$.errors[1].message"], ["invalid_value", "$.errors[1].field"]].sort, found(tree).sort
  end

  def test_independent_conflicts_without_cascades
    assert_equal [["interaction_conflict", "$.params"], ["interaction_conflict", "$.method"], ["interaction_conflict", "$.frame"]].sort,
      found({ui: "button", label: "x", params: {id: "1"}, method: "post", confirm: "Sure?", frame: "f"}).sort
    # The broken href is the problem, not the props that depend on it.
    assert_equal [["invalid_value", "$.href"]], found({ui: "button", label: "x", href: "javascript:x", method: "post", confirm: "Sure?"})
    assert_equal [["invalid_value", "$.icon"]], found({ui: "button", label: "x", icon_only: true, icon: "nope"})
    assert_equal [["rule_violation", "$.icon"], ["rule_violation", "$.trailing"]], found({ui: "button", label: "x", icon_only: true, trailing: "check"})
    assert_equal [["invalid_value", "$.data"]], found({ui: "button", label: "x", data: {"tone" => "x", "b c" => "y"}})
    assert_equal [["reserved_attribute", "$.data.tone"], ["rule_violation", "$.icon"]], found({ui: "button", label: "x", icon_only: true, data: {"tone" => "x"}})
    assert_equal [["reserved_attribute", "$.data.tone"], ["reserved_attribute", "$.data.bpu-x"]], found({ui: "button", label: "x", data: {"tone" => "x", "bpu-x" => "y"}})
  end

  def test_uneven_rows_and_missing_headers
    table = BauplanUI.catalog.fetch("table").fetch("example").transform_keys(&:to_sym)
    size = table[:headers].size
    cell = {ui: "text", text: "x"}
    good = [cell] * size
    assert_equal [["rule_violation", "$.rows[0]"], ["rule_violation", "$.rows[2]"]], found({ui: "table", headers: table[:headers], rows: [good + [cell], good, good + [cell]]}.merge(table.slice(:caption, :label)))
    assert_includes found(table.except(:headers)), ["missing_property", "$.headers"]
  end

  def test_renderer_rules_across_siblings_even_beside_contract_errors
    bad = {ui: "link", label: "x"}
    assert_equal [["invalid_value", "$.gap"], ["component_rule", "$.children[0].href"], ["component_rule", "$.children[1].children[0].href"]],
      found({ui: "stack", gap: "huge", children: [bad, {ui: "stack", children: [bad]}]})
    assert_equal [["component_rule", "$.children[0].href"], ["component_rule", "$.children[1].href"]], found({ui: "stack", children: [bad, bad]})
  end

  def test_renderer_that_names_itself_root_gets_a_real_path
    example = JSON.parse(JSON.generate(BauplanUI.catalog.fetch("questionnaire").fetch("example")))
    question = example["questions"].index { |q| q["options"] }
    example["questions"][question]["value"] = "missing-choice"
    result = issues({ui: "stack", children: [example]})
    assert(result.any?)
    assert(result.all? { |i| i[:path].start_with?("$.children[0].questions[#{question}]") }, result.inspect)
  end

  def test_recipes
    panel = {ui: "diagnostics_panel", title: "x", actions: [{ui: "button", label: "Go"}]}
    assert_empty issues(panel)
    assert_equal [["missing_property", "$.title"], ["invalid_kind", "$.actions[0]"]].sort, found({ui: "diagnostics_panel", actions: [{ui: "text", text: "x"}]}).sort
    root = "$>diagnostics_panel"
    assert_equal [["invalid_value", "#{root}.children[0].label"], ["invalid_value", "#{root}.children[1].tone"]], found(panel.merge(broken: "node"))
    assert_equal [["component_rule", "#{root}.children[0].href"]], found(panel.merge(broken: "rule"))
    # One mistake in a slot is reported once, not at its authored and expanded places.
    assert_equal [["component_rule", "#{root}.footer[0].href"]], found(panel.merge(actions: [{ui: "link", label: "x"}]))
    assert_equal ["recipe_error"], issues(panel.merge(broken: "kind")).map { |i| i[:code] }
    assert_equal [["exception", "$"]], found(panel.merge(broken: "raise"))
    assert_equal ["recipe_error"], issues({ui: "diagnostics_loop"}).map { |i| i[:code] }
    both = {ui: "stack", children: [panel.merge(broken: "raise"), panel, {ui: "badge"}]}
    assert_equal [["exception", "$.children[0]"], ["missing_property", "$.children[2].label"]], found(both)
  end

  def test_model_bindings_explain_themselves_once
    tree = {ui: "stack", children: [{ui: "input", attribute: "name", nope: 1},
      {ui: "fields_for", association: "tracks", children: [{ui: "input", attribute: "title"}]}, {ui: "badge"}]}
    result = issues(tree)
    assert_equal [["model_binding", "$.children[0]"], ["model_binding", "$.children[1]"], ["missing_property", "$.children[2].label"]], result.map { |i| [i[:code], i[:path]] }
    assert_includes result.first[:suggestion], "bauplan_ui_form"
    summary = issues({ui: "error_summary", focus: "x"})
    assert_equal [["model_binding", "$.errors"], ["invalid_value", "$.focus"]], summary.map { |i| [i[:code], i[:path]] }.select { |_, path| %w[$.errors $.focus].include?(path) }
    assert_includes summary.find { |i| i[:path] == "$.errors" }[:suggestion], "bauplan_ui_form"
  end

  def test_tricky_inputs
    cyclic = {ui: "stack"}
    cyclic[:children] = [cyclic]
    assert_equal ["too_deep"], issues(cyclic).map { |i| i[:code] }
    [[], "", true, {ui: nil}, {ui: []}, {ui: "stack", children: {}}, {ui: "stack", children: nil}, {ui: "button", label: "\xff"},
     {ui: "button", label: "x", data: {nil => "x"}}, {ui: "button", label: "x", data: []}, {ui: "progress", label: "x", value: "5"}, {nil => 1, ui: "button"}].each do |node|
      refute_empty issues(node), node.inspect
      assert(issues(node).all? { |i| BauplanUI::Diagnostics::CODES.include?(i[:code]) && i[:path].start_with?("$") })
    end
  end

  def test_input_is_not_mutated_and_state_does_not_leak
    tree = Ractor.make_shareable(JSON.parse(JSON.generate({ui: "stack", children: [{ui: "button", label: "x", data: {tone: "x"}}, {ui: "link", label: "x"}]})))
    copy = Marshal.dump(tree)
    first = issues(tree)
    assert_equal first, issues(tree)
    assert_equal copy, Marshal.dump(tree)
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(tree) }
  end

  # Break every catalog example in many ways; the verdict must always match the renderer,
  # and the renderer's own first failure must be among the issues.
  def test_agrees_with_the_renderer_on_mutated_catalog
    random = Random.new(Integer(ENV.fetch("DIAGNOSTICS_SEED", "1300")))
    junk = [nil, "", " ", "x", "false", -1, 3.5, true, [], {}, ["x"], {"ui" => "badge"}, {"ui" => "link", "label" => "x"}, "/x", "2026-01-01"]
    checked = invalid = 0
    BauplanUI.catalog.each do |name, entry|
      [entry["example"], *entry.fetch("variants", {}).values].each do |example|
        12.times do
          tree = JSON.parse(JSON.generate(example))
          random.rand(1..3).times { mutate(tree, random, junk) }
          expected = begin
            BauplanUI.render(tree)
            nil
          rescue StandardError => e
            e
          end
          result = issues(tree)
          assert_equal expected.nil?, result.empty?, "#{name}: #{expected.inspect}\n#{result}\n#{JSON.generate(tree)}"
          checked += 1
          next unless expected
          invalid += 1
          next unless expected.is_a?(BauplanUI::Invalid)
          assert result.any? { |i| i[:message] == expected.detail }, "#{name}: #{expected.message}\n#{result}\n#{JSON.generate(tree)}"
        end
      end
    end
    assert_operator checked, :>, 500
    assert_operator invalid, :>, 300
  end

  def mutate(tree, random, junk)
    spots = []
    walk = lambda do |value|
      case value
      when Hash then value.each { |k, v| spots << [value, k]; walk.(v) }
      when Array then value.each_with_index { |v, i| spots << [value, i]; walk.(v) }
      end
    end
    walk.(tree)
    return if spots.empty?
    owner, key = spots.sample(random: random)
    case random.rand(4)
    when 0 then owner.is_a?(Hash) ? owner.delete(key) : owner.delete_at(key)
    when 1 then owner.is_a?(Hash) ? owner["extra"] = 1 : owner << junk.sample(random: random)
    else owner[key] = JSON.parse(JSON.generate(junk.sample(random: random)))
    end
  end
end
