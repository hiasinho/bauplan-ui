# frozen_string_literal: true
require "minitest/autorun"
require "json"
require "nokogiri"
require "action_view"
require_relative "../lib/bauplan_ui"

BauplanUI.compose :inline_probe_note, kind: :content, required: {summary: :inline} do |n|
  {ui: :text, text: n[:summary]}
end

class InlineTextTest < Minitest::Test
  CHILD = {ui: :text, text: "Body"}.freeze
  # [node builder, selector of the element that receives the inline value]
  TARGETS = {
    "text.text" => [->(v) { {ui: :text, text: v} }, ".bpu-text"],
    "empty.description" => [->(v) { {ui: :empty, title: "No plans", description: v} }, ".bpu-empty-desc"],
    "item.description" => [->(v) { {ui: :item, title: "Plan", description: v} }, ".bpu-item-desc"],
    "alert.description" => [->(v) { {ui: :alert, title: "Notice", description: v} }, ".bpu-alert-desc"],
    "card.description" => [->(v) { {ui: :card, title: "Review", description: v, children: [CHILD]} }, ".bpu-panel-head p"],
    "description_list.value" => [->(v) { {ui: :description_list, items: [{term: "Room", value: v}]} }, ".bpu-dl-value"],
    "description_list.detail" => [->(v) { {ui: :description_list, items: [{term: "Room", value: "B2", detail: v}]} }, ".bpu-dl-detail"],
    "message.text" => [->(v) { {ui: :message, author: "Maya", text: v} }, ".bpu-bubble-text"],
    "bubble.text" => [->(v) { {ui: :bubble, text: v} }, ".bpu-bubble-text"]
  }.freeze
  LINK = {label: "open it", href: "/plans"}.freeze
  MIXED = ["  Read ", {strong: "the plan"}, " ", {em: "today"}, ", then ", LINK, ".  "].freeze
  MIXED_TEXT = "  Read the plan today, then open it.  "

  def fragment(node = nil, scope: "test", **props) = Nokogiri::HTML5.fragment(BauplanUI.render(node || props, scope: scope))

  def target(name, value)
    build, selector = TARGETS.fetch(name)
    found = fragment(build.call(value)).css(selector)
    assert_equal 1, found.size, "#{name}: expected one #{selector}"
    found.first
  end

  def invalid(node)
    assert_raises(BauplanUI::Invalid, "accepted #{node.inspect}") { BauplanUI.validate(node) }
  end

  def text_of(runs) = runs.map { |run| run.is_a?(String) ? run : run.values_at(:strong, :em, :label).compact.first }.join

  def assert_no_nested_controls(doc)
    assert_empty doc.css("a a, a button, button a, button button")
  end

  def test_card_description_without_a_heading_or_actions
    card = fragment(ui: :card, description: [LINK], children: [CHILD])
    assert_equal "/plans", card.at_css(".bpu-panel-head p a")["href"]
    assert_empty card.css("h2")
  end

  def test_collect_all_errors_within_one_sentence
    errors = BauplanUI.diagnose(ui: :text, text: [{label: "Read"}, {em: ""}, {strong: false}])
    assert_equal [["missing_property", "$.text[0].href"], ["invalid_value", "$.text[1].em"],
      ["invalid_value", "$.text[2].strong"]], errors.map { |issue| issue.values_at(:code, :path) }
  end

  def test_plain_strings_stay_one_escaped_text_node
    value = "  Spaced <b>not markup</b> &amp; kept  "
    TARGETS.each_key do |name|
      element = target(name, value)
      assert_equal value, element.text, name
      assert_empty element.element_children, name
    end
  end

  def test_runs_render_in_order_with_exact_spacing_and_only_three_elements
    TARGETS.each_key do |name|
      element = target(name, MIXED)
      assert_equal MIXED_TEXT, element.text, name
      assert_equal %w[strong em a], element.element_children.map(&:name), name
      strong, em, link = element.element_children
      assert_equal ["the plan", "today", "open it"], [strong.text, em.text, link.text], name
      assert_equal "/plans", link["href"], name
      assert_empty link.attribute_nodes.map(&:name) - %w[href class], "#{name}: links only take href"
      assert_empty strong.attribute_nodes.map(&:name) - %w[class], name
      assert_empty em.attribute_nodes.map(&:name) - %w[class], name
    end
  end

  def test_json_and_symbol_trees_render_the_same_and_input_is_not_mutated
    frozen = MIXED.map { |run| run.dup.freeze }.freeze
    TARGETS.each do |name, (build, _)|
      node = build.call(frozen)
      html = BauplanUI.render(node, scope: "s")
      assert_equal html, BauplanUI.render(JSON.parse(JSON.generate(node)), scope: "s"), name
      assert_equal html, BauplanUI.render(BauplanUI.validate(node), scope: "s"), "#{name}: not idempotent"
    end
    assert_equal MIXED, frozen
  end

  def test_whitespace_runs_are_allowed_between_visible_runs
    element = target("text.text", [{strong: "North"}, " ", {em: "wing"}])
    assert_equal "North wing", element.text
    assert_equal "a\n b", target("text.text", ["a", "\n ", "b"]).text
  end

  def test_accepts_every_documented_href_form
    ["/plans", "?view=open", "#notes", "https://example.test/a", "mailto:desk@example.test", "tel:+4312345"].each do |href|
      link = target("text.text", [{label: "Go", href: href}]).at_css("a")
      assert_equal href, link["href"]
    end
  end

  BAD_RUNS = [
    [], ["   "], ["\n\t"], ["  ", " "],
    [["nested"]], ["a", ["b"]], [{strong: ["a"]}],
    [1], [nil], ["a", true], [{}],
    [{strong: ""}], [{strong: "  "}], [{em: nil}], [{strong: 5}],
    [{strong: "a", em: "b"}], [{strong: "a", class: "x"}], [{em: "a", style: "color:red"}],
    [{html: "<b>x</b>"}], [{raw: "x"}], [{ui: "button", label: "Run"}], [{script: "alert(1)"}],
    [{label: "Plan"}], [{href: "/plans"}], [{label: " ", href: "/plans"}],
    [{label: "Plan", href: "/plans", target: "_blank"}], [{label: "Plan", href: "/plans", onclick: "x()"}],
    [{label: "Plan", href: "/plans", data: {action: "a#b"}}], [{label: "Plan", href: "/plans", action: "a#b"}],
    [{label: "Plan", href: "javascript:alert(1)"}], [{label: "Plan", href: "data:text/html,x"}],
    [{label: "Plan", href: "//evil.test"}], [{label: "Plan", href: "http://example.test"}],
    [{label: "Plan", href: "/a b"}], [{label: "Plan", href: ""}], [{label: "Plan", href: nil}],
    {strong: "bare record"}, {label: "Plan", href: "/plans"}, nil, 7, true, "", "   "
  ].freeze

  def test_rejects_everything_outside_the_three_record_shapes
    BAD_RUNS.each { |value| invalid(ui: :text, text: value) }
  end

  def test_every_target_uses_the_same_closed_type
    TARGETS.each do |name, (build, _)|
      BauplanUI.validate(build.call([{strong: "ok"}]))
      [[], [{html: "x"}], [["x"]], [{label: "x", href: "javascript:x"}]].each { |value| invalid(build.call(value)) }
    end
  end

  def test_names_titles_and_unlisted_text_props_stay_plain
    runs = ["Plain ", {strong: "no"}]
    [
      {ui: :card, title: runs, children: [CHILD]}, {ui: :card, label: runs, href: "/a", children: [CHILD]},
      {ui: :item, title: runs}, {ui: :item, title: "t", meta: runs},
      {ui: :alert, title: runs}, {ui: :empty, title: runs},
      {ui: :description_list, items: [{term: runs, value: "x"}]},
      {ui: :message, author: runs, text: "x"}, {ui: :bubble, text: "x", meta: runs},
      {ui: :button, label: runs}, {ui: :typography, variant: "body", text: runs},
      {ui: :page_header, title: "t", description: runs}
    ].each { |node| invalid(node) }
  end

  def test_hidden_text_placeholder_rule_is_unchanged
    BauplanUI.validate(ui: :text, text: "", hidden: true)
    invalid(ui: :text, text: "")
    invalid(ui: :text, text: "", hidden: true, role: "title")
    invalid(ui: :text, text: "", hidden: true, role: "heading")
  end

  def test_run_content_is_escaped_including_rails_safe_strings
    hostile = "<img src=x onerror=alert(1)>"
    runs = [hostile, hostile.html_safe, {strong: hostile}, {em: hostile.html_safe}, {label: hostile, href: "/a"}]
    TARGETS.each_key do |name|
      element = target(name, runs)
      assert_empty element.css("img"), name
      assert_equal hostile * 5, element.text, name
    end
    href = %(/plans?a=1&amp;b=2&q="><script>x</script>).delete(" ")
    link = target("text.text", [{label: "&amp; &lt;", href: href}]).at_css("a")
    assert_equal href, link["href"], "href must reach the browser literally"
    assert_equal "&amp; &lt;", link.text
    assert_equal ["href"], link.attribute_nodes.map(&:name) - ["class"]
  end

  def test_item_without_an_embedded_link_keeps_the_whole_row_action
    [["Plain ", {strong: "bold"}, {em: " soft"}], "Plain"].each do |value|
      doc = fragment(ui: :item, title: "Plan", href: "/plans/1", description: value)
      assert doc.at_css("a.bpu-item[href='/plans/1']"), "row should remain one link for #{value.inspect}"
      assert_empty doc.css("[data-bpu-surface], .bpu-item a")
    end
    doc = fragment(ui: :item, title: "Plan", action: "plan#open", description: [{em: "soft"}])
    assert doc.at_css("button.bpu-item")
  end

  def test_item_with_an_embedded_link_separates_the_two_destinations
    doc = fragment(ui: :item, title: "Plan", href: "/plans/1", description: MIXED)
    assert_no_nested_controls(doc)
    assert doc.at_css("div.bpu-item[data-bpu-surface]")
    assert_equal "/plans/1", doc.at_css("a.bpu-item-link[data-bpu-primary]")["href"]
    assert_equal "/plans", doc.at_css(".bpu-item-desc a")["href"]

    doc = fragment(ui: :item, title: "Plan", action: "plan#open", description: MIXED)
    assert_no_nested_controls(doc)
    assert doc.at_css("div.bpu-item[data-bpu-surface] button.bpu-item-link[data-bpu-primary]")

    doc = fragment(ui: :item, title: "Plan", description: MIXED)
    assert_empty doc.css("[data-bpu-surface], [data-bpu-primary], button")

    [{href: "/plans/1"}, {action: "plan#open"}].each do |binding|
      doc = fragment({ui: :item, title: "Plan", disabled: true, description: MIXED}.merge(binding))
      assert_no_nested_controls(doc)
      assert_empty doc.css("[data-bpu-surface]")
      assert_empty doc.css(".bpu-item-desc a")
      assert_equal MIXED_TEXT, doc.at_css(".bpu-item-desc").text
    end
  end

  def test_nested_bound_card_and_item_pass_lint
    tree = {ui: :card, title: "Review", href: "#review", description: MIXED, children: [
      {ui: :text, text: MIXED},
      {ui: :item, title: "Linked", href: "#one", description: MIXED},
      {ui: :item, title: "Plain", href: "#two", description: [{strong: "bold"}]}
    ]}
    assert_no_nested_controls(fragment(tree))
    assert_empty BauplanUI.lint(tree, document: true)
  end

  def test_errors_point_at_the_bad_run_without_dumping_objects
    node = {ui: :text, text: ["ok", {label: "x", href: "javascript:x"}]}
    error = invalid(node)
    assert_match(/\A\$\.text\[1\]/, error.path)
    issues = BauplanUI.diagnose(node)
    refute_empty issues
    assert_match(/\A\$\.text\[1\]/, issues.first[:path])
    assert_empty BauplanUI.diagnose(ui: :text, text: MIXED)

    two = BauplanUI.diagnose(ui: :stack, children: [{ui: :text, text: []}, {ui: :alert, title: "t", description: [{html: "x"}]}])
    assert two.any? { |i| i[:path].start_with?("$.children[0].text") }, two.inspect
    assert two.any? { |i| i[:path].start_with?("$.children[1].description") }, two.inspect

    record = Class.new { def inspect = "SECRET-RECORD" ; def to_s = "SECRET-RECORD" }.new
    [[record], [{strong: record}], [{label: "x", href: record}], record].each do |value|
      message = invalid(ui: :text, text: value).message
      refute_includes message, "SECRET"
      refute_includes BauplanUI.diagnose(ui: :text, text: value).to_s, "SECRET"
    end
  end

  def test_contract_and_project_recipes_see_the_inline_type
    assert_equal :inline, BauplanUI.contract("text", compact: true)[:required][:text]
    assert BauplanUI.contract[:types].key?(:inline)
    assert_equal MIXED_TEXT, fragment({ui: :inline_probe_note, summary: MIXED}).at_css(".bpu-text").text
    assert_equal "Plain", fragment({ui: :inline_probe_note, summary: "Plain"}).at_css(".bpu-text").text
    invalid(ui: :inline_probe_note, summary: [{html: "x"}])
  end

  def test_inline_builds_flat_runs
    assert_equal ["Read ", LINK], BauplanUI.inline("Read %{link}", link: LINK)
    runs = BauplanUI.inline("  %{who} moved %{what} %{when}. ", who: "Maya", what: {strong: "the review"}, when: {em: "today"})
    assert runs.all? { |run| run.is_a?(String) || run.is_a?(Hash) }, runs.inspect
    assert_equal "  Maya moved the review today. ", text_of(runs)
    assert_equal [{strong: "the review"}, {em: "today"}], runs.grep(Hash)
    BauplanUI.validate(ui: :text, text: runs)
    assert_equal "Plain only", text_of(BauplanUI.inline("Plain only"))
  end

  def test_inline_keeps_translation_order_and_literal_text
    english = BauplanUI.inline("%{first} before %{second}", first: {strong: "A"}, second: {em: "B"})
    reordered = BauplanUI.inline("%{second} after %{first}", first: {strong: "A"}, second: {em: "B"})
    assert_equal [{strong: "A"}, " before ", {em: "B"}], english
    assert_equal [{em: "B"}, " after ", {strong: "A"}], reordered
    assert_equal "100% of 4", text_of(BauplanUI.inline("100% of %{n}", n: "4"))
  end

  def test_inline_interpolates_once
    runs = BauplanUI.inline("%{a} / %{b} / %{c}", a: "%{b}", b: "two", c: {strong: "%{a}"})
    assert_equal "%{b} / two / %{a}", text_of(runs)
  end

  def test_inline_rejects_missing_extra_and_non_run_parts
    bad = [
      ["Read %{link}", {}],
      ["Read %{link}", {other: "x"}],
      ["Read %{link}", {link: LINK, extra: "x"}],
      ["Read", {extra: "x"}],
      ["Read %{link}", {link: ["a"]}],
      ["Read %{link}", {link: [LINK]}],
      ["Read %{link}", {link: nil}],
      ["Read %{link}", {link: 4}],
      ["Read %{link}", {link: :plans}],
      ["Read %{link}", {link: {html: "x"}}],
      ["Read %{link}", {link: LINK.merge(target: "_blank")}],
      ["Read %{link}", {link: {label: "x", href: "javascript:x"}}],
      ["Read %{link}", {link: {strong: " "}}]
    ]
    bad.each do |template, parts|
      assert_raises(ArgumentError, "accepted #{template.inspect} #{parts.inspect}") { BauplanUI.inline(template, **parts) }
    end
    [nil, 3, ["Read"]].each { |template| assert_raises(ArgumentError) { BauplanUI.inline(template) } }
  end

  def test_inline_does_not_mutate_parts
    part = {label: "Plan", href: "/plans"}
    BauplanUI.inline("Read %{link}", link: part)
    assert_equal({label: "Plan", href: "/plans"}, part)
  end

  def test_inline_link_detects_only_link_runs
    assert BauplanUI.inline_link?(["Read ", LINK])
    assert BauplanUI.inline_link?(BauplanUI.validate(ui: :text, text: MIXED)[:text])
    [nil, "Read /plans", ["Read"], ["a", {strong: "b"}, {em: "c"}]].each do |value|
      refute BauplanUI.inline_link?(value), value.inspect
    end
  end
end
