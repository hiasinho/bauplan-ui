# frozen_string_literal: true
require "minitest/autorun"
require_relative "../lib/bauplan_ui"

class ProjectLeafTest < Minitest::Test
  SECRET = "owner-token-7f3a"
  # Every way of dumping the object leads to SECRET, so a leak is easy to spot.
  Survey = Struct.new(:title, :secret) do
    def inspect = "#<Survey #{secret}>"
    alias_method :to_s, :inspect
  end
  class SiteSurvey < Survey; end

  TEXT = {ui: :text, text: "Body"}.freeze

  def setup
    @added = []
  end

  def teardown
    @added.each do |name|
      BauplanUI.registry.delete(name)
      BauplanUI.recipes.delete(name)
      draw = :"draw_#{name}"
      BauplanUI::View.remove_method(draw) if BauplanUI::View.method_defined?(draw, false)
    end
  end

  def track(name) = @added.push(name.to_s).last

  # A renderer that records what it was handed.
  def leaf(name, seen = [], fits: :content, kind: :survey_leaf, required: {survey: {ruby: Survey}}, **options)
    track(name)
    BauplanUI.register(name.to_sym, kind: kind, fits: fits, required: required, optional: BauplanUI::BASE, **options) do |n|
      seen << n[:survey]
      span(**attrs(n), class: "project-survey") { plain n[:survey] ? n[:survey].title : "No survey" }
    end
    seen
  end

  def slot_recipe(name, kinds)
    track(name)
    BauplanUI.compose(name.to_sym, kind: :layout, slots: {entries: kinds}) do |p|
      {ui: :stack, children: p.fetch(:entries, [])}
    end
  end

  def survey(title = "North wing") = Survey.new(title, SECRET)
  def node(value = survey, ui: "site_survey") = {ui: ui, survey: value}

  def placements(child)
    {
      root: child,
      card: {ui: :card, title: "Visit", children: [child]},
      layouts_in_card: {ui: :card, title: "Visit", children: [
        {ui: :stack, children: [{ui: :grid, children: [{ui: :cluster, children: [child]}]}]}
      ]},
      page: {ui: :page, main: [{ui: :stack, children: [child]}]},
      content_slot: {ui: :content_entries, entries: [child]},
      own_kind_slot: {ui: :survey_entries, entries: [child]},
      item_leading: {ui: :item, title: "Visit", leading: child},
      native_form: {ui: :form, url: "/visits", method: :post, children: [child]}
    }
  end

  def test_fitting_leaf_fills_content_slots_and_its_own_kind_slot
    seen = leaf("site_survey")
    slot_recipe("content_entries", [:content])
    slot_recipe("survey_entries", [:survey_leaf])
    object = survey

    placements(node(object)).each do |place, tree|
      seen.clear
      assert_includes BauplanUI.render(tree), "North wing", place
      assert seen.any?, "#{place} did not reach the renderer"
      assert seen.all? { |value| value.equal?(object) }, "#{place} did not receive the same object"
      assert_empty BauplanUI.diagnose(tree), place.to_s
      BauplanUI.validate(tree)
    end
  end

  def test_fitting_leaf_is_accepted_by_lint
    skip "nokogiri is not installed" unless Gem::Specification.find_all_by_name("nokogiri").any?
    seen = leaf("site_survey")
    object = survey
    tree = {ui: :card, title: "Visit", children: [{ui: :stack, children: [node(object).merge(id: "visit")]}]}

    assert_empty BauplanUI.lint(tree)
    assert_empty BauplanUI.lint(tree, document: true)
    assert seen.all? { |value| value.equal?(object) }

    twice = BauplanUI.lint({ui: :stack, children: [node.merge(id: "visit"), node.merge(id: "visit")]})
    assert_equal [["duplicate_id", "$.children[1].id"]], twice.map { |i| i.values_at(:code, :path) }
    refute_includes twice.inspect, SECRET
  end

  def test_a_recipe_can_build_the_object_for_a_leaf
    seen = leaf("site_survey")
    track("survey_card")
    object = survey("Built by recipe")
    BauplanUI.compose(:survey_card, kind: :group, required: {title: :text}) do |p|
      {ui: :card, title: p[:title], children: [{ui: :site_survey, survey: object}]}
    end
    tree = {ui: :stack, children: [{ui: :survey_card, title: "Visit"}]}

    assert_includes BauplanUI.render(tree), "Built by recipe"
    assert_same object, seen.fetch(0)
    assert_empty BauplanUI.diagnose(tree)
  end

  def test_string_keys_around_the_object_are_accepted
    seen = leaf("site_survey")
    object = survey
    BauplanUI.render({"ui" => "stack", "children" => [{"ui" => "site_survey", "survey" => object}]})
    assert_same object, seen.fetch(0)
  end

  def test_fitting_leaf_never_enters_actions_or_unrelated_slots
    leaf("site_survey")
    slot_recipe("action_entries", [:action])
    slot_recipe("control_entries", [:control])
    slot_recipe("toolbar_entries", %i[layout action])
    rejected = {
      "$.actions[0]" => {ui: :card, title: "Visit", children: [TEXT], actions: [node]},
      "$.footer[0]" => {ui: :card, title: "Visit", children: [TEXT], footer: [node]},
      # A layout inside a restricted slot keeps the restriction for its children.
      "$.entries[0].children[0]" => {ui: :toolbar_entries, entries: [{ui: :cluster, children: [node]}]},
      "$.entries[0]" => {ui: :action_entries, entries: [node]}
    }
    rejected["control entries"] = {ui: :control_entries, entries: [node]}

    rejected.each do |path, tree|
      error = assert_raises(BauplanUI::Invalid, path) { BauplanUI.render(tree) }
      assert_equal path, error.path unless path == "control entries"
      assert_match "not allowed", error.message
      refute_includes error.message, SECRET
      issues = BauplanUI.diagnose(tree)
      assert_equal ["invalid_kind"], issues.map { |i| i[:code] }.uniq, path
      refute_includes issues.inspect, SECRET
    end
  end

  def test_without_fits_a_custom_kind_only_enters_its_own_slots
    leaf("site_survey", fits: nil)
    slot_recipe("content_entries", [:content])
    slot_recipe("survey_entries", [:survey_leaf])
    assert_includes BauplanUI.render({ui: :survey_entries, entries: [node]}), "North wing"
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render({ui: :content_entries, entries: [node]}) }
    assert_equal "$.entries[0]", error.path
    refute BauplanUI.contract("site_survey", compact: true).key?(:fits)
  end

  def test_fits_is_reserved_for_content_on_a_new_kind_of_renderer
    [{kind: :survey_leaf, fits: :action}, {kind: :survey_leaf, fits: :layout}, {kind: :survey_leaf, fits: "content"},
     {kind: :action, fits: :content}, {kind: :control, fits: :content}].each do |options|
      track("bad_leaf")
      assert_raises(ArgumentError, options.inspect) { BauplanUI.register(:bad_leaf, **options) { |_| span } }
      refute BauplanUI.registry.key?("bad_leaf"), options.inspect
    end
    # No renderer, or a recipe, is not a leaf.
    assert_raises(ArgumentError) { BauplanUI.register(:bad_leaf, kind: :survey_leaf, fits: :content) }
    assert_raises(ArgumentError) { BauplanUI.compose(:bad_leaf, kind: :survey_leaf, fits: :content) { |_| TEXT } }
    refute BauplanUI.registry.key?("bad_leaf")
    refute BauplanUI.recipes.key?("bad_leaf")
  end

  def test_only_instances_of_the_named_class_are_accepted
    seen = leaf("site_survey")
    subclass = SiteSurvey.new("Annex", SECRET)
    assert_includes BauplanUI.render(node(subclass)), "Annex"
    assert_same subclass, seen.last

    lookalike = Struct.new(:title, :secret).new("Fake", SECRET)
    bad = [nil, true, 7, SECRET, "Survey", :survey, Survey, lookalike, [survey],
           {title: "North wing", secret: SECRET}, {"title" => "North wing", "secret" => SECRET}]
    seen.clear
    bad.each_with_index do |value, index|
      tree = {ui: :card, title: "Visit", children: [node(value)]}
      error = assert_raises(BauplanUI::Invalid, "value #{index}") { BauplanUI.render(tree) }
      assert_equal "$.children[0].survey", error.path, "value #{index}"
      assert_includes error.message, "Survey"
      refute_includes error.message, SECRET, "value #{index}"
      issues = BauplanUI.diagnose(tree)
      assert_equal [["invalid_value", "$.children[0].survey"]], issues.map { |i| i.values_at(:code, :path) }, "value #{index}"
      refute_includes issues.inspect, SECRET, "value #{index}"
      refute_includes BauplanUI.lint(tree).inspect, SECRET, "value #{index}"
    end
    assert_empty seen
  end

  def test_errors_around_the_object_do_not_dump_it
    leaf("site_survey")
    {
      "$.colour" => node.merge(colour: "red"),
      "$.data.bpu-state" => node.merge(data: {"bpu-state" => "open"}),
      "$.id" => node.merge(id: "two words")
    }.each do |path, tree|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(tree) }
      assert_equal path, error.path
      refute_includes error.message, SECRET
      refute_includes BauplanUI.diagnose(tree).inspect, SECRET
    end

  end

  def test_an_object_where_a_node_or_list_belongs_is_not_dumped
    object = survey
    [{ui: :stack, children: object}, {ui: :stack, children: [object]},
     {ui: :card, title: "Visit", children: [TEXT], media: object}].each_with_index do |tree, index|
      error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(tree) }
      refute_includes error.message, SECRET, "tree #{index}"
      refute_includes BauplanUI.diagnose(tree).inspect, SECRET, "tree #{index}"
    end
  end

  def test_an_object_in_an_ordinary_prop_reports_its_class_only
    object = survey
    {
      "$.ui" => {ui: object},
      "$.text" => {ui: :text, text: object},
      "$.disabled" => {ui: :button, label: "Open", disabled: object},
      "$.icon" => {ui: :button, label: "Open", icon: object},
      "$.gap" => {ui: :stack, children: [], gap: object},
      "$.data.survey" => {ui: :text, text: "Note", data: {"survey" => object}}
    }.each do |path, tree|
      error = assert_raises(BauplanUI::Invalid, path) { BauplanUI.render(tree) }
      assert_equal path, error.path
      assert_includes error.message, "ProjectLeafTest::Survey"
      refute_includes error.message, SECRET, path
      refute_includes BauplanUI.diagnose(tree).inspect, SECRET, path
    end
  end

  def test_required_object_props_cannot_carry_a_portable_example
    [{ui: "site_survey"}, {ui: "site_survey", survey: {title: "Sample"}}].each do |example|
      assert_raises(ArgumentError) { leaf("site_survey", example: example) }
      refute BauplanUI.registry.key?("site_survey")
      refute BauplanUI::View.method_defined?(:draw_site_survey)
    end

    leaf("site_survey", description: "A site survey.")
    entry = BauplanUI.contract("site_survey", compact: true)
    refute entry.key?(:example)
    refute entry.key?("example")
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.example("site_survey") }
    assert_match "no example", error.message
  end

  def test_optional_object_props_allow_an_example_that_omits_them
    example = {ui: "site_survey", label: "Sample"}
    seen = []
    track("site_survey")
    BauplanUI.register(:site_survey, kind: :survey_leaf, fits: :content, required: {label: :text},
      optional: {survey: {ruby: Survey}}, example: example) do |n|
      seen << n[:survey]
      span { plain n[:label] }
    end

    assert_equal({"ui" => "site_survey", "label" => "Sample"}, BauplanUI.example("site_survey"))
    assert_includes BauplanUI.render(BauplanUI.example("site_survey")), "Sample"
    assert_nil seen.last
    object = survey
    BauplanUI.render({ui: :site_survey, label: "Live", survey: object})
    assert_same object, seen.last

    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render({ui: :site_survey, label: "Live", survey: SECRET}) }
    assert_equal "$.survey", error.path
    refute_includes error.message, SECRET
  end

  def test_an_example_cannot_supply_an_optional_object_from_data
    track("site_survey")
    registered = begin
      BauplanUI.register(:site_survey, kind: :survey_leaf, optional: {survey: {ruby: Survey}},
        example: {ui: :site_survey, survey: {title: "Sample"}}) { |_| span { plain "Sample" } }
      true
    rescue ArgumentError
      false
    end
    # Rejecting at registration and reporting when read are both fine; publishing it is not.
    return refute BauplanUI.registry.key?("site_survey") unless registered

    assert_raises(BauplanUI::Invalid) { BauplanUI.example("site_survey") }
    refute BauplanUI.contract("site_survey", compact: true).key?("example")
  end

  def test_object_types_are_top_level_props_only
    invalid = [
      {required: {name: {ruby: Survey}}},
      {optional: {disabled: {ruby: Survey}}},
      {required: {surveys: {list: {ruby: Survey}}}},
      {required: {group: {record: {survey: {ruby: Survey}}}}},
      {optional: {group: {record: {label: :text}, optional: {survey: {ruby: Survey}}}}},
      {required: {survey: {ruby: "ProjectLeafTest::Survey"}}},
      {required: {survey: {ruby: survey}}},
      {required: {survey: {ruby: Class.new}}}
    ]
    invalid.each_with_index do |props, index|
      track("bad_leaf")
      error = assert_raises(ArgumentError, "case #{index}") do
        BauplanUI.register(:bad_leaf, kind: :survey_leaf, **props) { |_| span }
      end
      refute_includes error.message, SECRET
      refute BauplanUI.registry.key?("bad_leaf"), "case #{index}"
    end
  end

  def test_fitting_leaf_can_back_a_content_recipe_but_not_an_action
    leaf("site_survey")
    %i[content action].each do |kind|
      name = track("survey_#{kind}")
      BauplanUI.compose(name, kind: kind) { {ui: :site_survey, survey: Survey.new("North wing")} }
    end
    card = {ui: :card, children: [{ui: :survey_content}]}
    assert_includes BauplanUI.render(card), "North wing"
    assert_empty BauplanUI.diagnose(card)
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(ui: :survey_action) }
  end

  def test_menu_rules_do_not_change_project_interaction_records
    track("site_link")
    record = {record: {label: :text}, optional: BauplanUI::INTERACTION.merge(checked: :bool, dialog: :id, data: :attrs)}
    BauplanUI.register(:site_link, kind: :content, required: {item: record}) do |n|
      span { plain n[:item][:label] }
    end
    tree = {ui: :site_link, item: {label: "Survey", href: "/visit", checked: true, dialog: "visit", data: {"bpu-x" => "1"}}}
    assert_includes BauplanUI.render(tree), "Survey"
    assert_empty BauplanUI.diagnose(tree)
  end

  def test_reloaded_model_has_an_actionable_error
    self.class.const_set(:Reloaded, Class.new)
    leaf("site_survey", required: {survey: {ruby: Reloaded}})
    self.class.send(:remove_const, :Reloaded)
    self.class.const_set(:Reloaded, Class.new)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node(Reloaded.new)) }
    assert_match(/reload/, error.message)
  ensure
    self.class.send(:remove_const, :Reloaded)
  end

  def test_recipes_cannot_declare_object_props
    track("survey_recipe")
    assert_raises(ArgumentError) do
      BauplanUI.compose(:survey_recipe, kind: :content, required: {survey: {ruby: Survey}}) { |_| TEXT }
    end
    refute BauplanUI.registry.key?("survey_recipe")
    refute BauplanUI.recipes.key?("survey_recipe")
  end

  def test_contracts_name_the_class_in_json_safe_form
    leaf("site_survey")
    compact = JSON.parse(JSON.generate(BauplanUI.contract("site_survey", compact: true)))
    assert_equal({"ruby" => "ProjectLeafTest::Survey"}, compact.dig("required", "survey"))
    assert_equal "survey_leaf", compact["kind"]
    assert_equal "content", compact["fits"]

    full = JSON.parse(JSON.generate(BauplanUI.contract))
    assert_equal compact.dig("required", "survey"), full.dig("components", "site_survey", "required", "survey")
    assert full.dig("types", "ruby")
    assert_equal :content, BauplanUI.summaries.dig("site_survey", :fits)

    # Describing the node must not replace the class the validator uses.
    assert_same Survey, BauplanUI.registry.dig("site_survey", :required, :survey, :ruby)
    assert_includes BauplanUI.render(node), "North wing"
  end

  def test_json_schema_disallows_the_object_property
    leaf("site_survey")
    track("noted_survey")
    BauplanUI.register(:noted_survey, kind: :survey_leaf, fits: :content, required: {label: :text},
      optional: {survey: {ruby: Survey}}) { |n| span { plain n[:label] } }

    required = BauplanUI.schema("site_survey").fetch("$defs").fetch("site_survey")
    assert_equal false, required.dig("properties", "survey")
    assert_includes required["required"], "survey"
    optional = BauplanUI.schema("noted_survey").fetch("$defs").fetch("noted_survey")
    assert_equal false, optional.dig("properties", "survey")
    refute_includes optional["required"], "survey"

    defs = JSON.parse(JSON.generate(BauplanUI.schema("card"))).fetch("$defs")
    assert(defs.values.any? { |d| d.dig("properties", "ui", "enum")&.include?("site_survey") },
      "card schema does not offer the fitting leaf")
    actions = JSON.generate(BauplanUI.schema("card").dig("$defs", "card", "properties", "actions"))
    reachable = actions.scan(%r{#/\$defs/([\w-]+)}).flatten.flat_map { |key| defs.dig(key, "anyOf") || [] }
      .flat_map { |branch| defs.dig(branch.fetch("$ref").split("/").last, "properties", "ui", "enum") || [] }
    assert_includes reachable, "button"
    refute_includes reachable, "site_survey"
  end
end
