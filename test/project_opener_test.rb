# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "open3"
require "rbconfig"
require "tempfile"
require_relative "../lib/bauplan_ui"

class ProjectOpenerTest < Minitest::Test
  TRIGGER = {label: "Floor notes", floor: "B2"}.freeze
  BODY = [{ui: :text, text: "Replace the north window."}].freeze

  def setup
    @registry, @recipes = BauplanUI.registry.dup, BauplanUI.recipes.dup
  end

  def teardown
    (BauplanUI.registry.keys - @registry.keys).each do |name|
      BauplanUI::View.remove_method("draw_#{name}") if BauplanUI::View.method_defined?("draw_#{name}", false)
    end
    BauplanUI.registry.replace(@registry)
    BauplanUI.recipes.replace(@recipes)
  end

  def opener(name, **options)
    BauplanUI.register_opener(name, required: {floor: :text}, **options) do |n|
      strong { plain n[:floor] }
      span { plain n[:label] }
    end
  end

  def button(node, selector: "button")
    Nokogiri::HTML5.fragment(BauplanUI.render(node)).at_css(selector)
  end

  def test_the_default_keeps_the_existing_button_markup
    opener(:plain_marker)
    opener(:explicit_marker, appearance: :button)
    expected = '<button type="button" class="bpu-btn" aria-label="Floor notes">' \
      '<span class="bpu-btn-body"><strong>B2</strong><span>Floor notes</span></span></button>'
    assert_equal expected, BauplanUI.render(TRIGGER.merge(ui: :plain_marker))
    assert_equal expected, BauplanUI.render(TRIGGER.merge(ui: :explicit_marker))
  end

  def test_chromeless_openers_stay_one_library_button
    %i[bare block].each do |appearance|
      opener(:"#{appearance}_marker", appearance: appearance)
      node = TRIGGER.merge(ui: :"#{appearance}_marker")
      found = button(node.merge(id: "marker", disabled: true, data: {row: "4"}))
      assert_equal %w[bpu-opener button marker 4], %w[class type id data-row].map { |name| found[name] }
      assert_equal appearance.to_s, found["data-bpu-appearance"]
      assert_equal "Floor notes", found["aria-label"]
      assert found.key?("disabled")
      assert_equal ["bpu-opener-body"], found.element_children.map { |child| child["class"] }
      refute button(node).key?("disabled")
    end
  end

  def test_every_overlay_wires_a_chromeless_trigger
    opener(:wired_marker, appearance: :bare)
    trigger = TRIGGER.merge(ui: :wired_marker)
    items = [{label: "Rename"}]
    {
      popover: {children: BODY}, hover_card: {children: BODY}, tooltip: {text: "Level two"},
      dropdown_menu: {items: items}, context_menu: {items: items}, toast: {title: "Saved"},
      command: {label: "Find", items: items}, dialog: {title: "Plans", children: BODY},
      drawer: {title: "Plans", children: BODY}, sheet: {title: "Plans", children: BODY},
      alert_dialog: {title: "Remove?", description: "Gone for good.", confirm: "Remove"}
    }.each do |overlay, props|
      node = {ui: overlay, trigger: trigger, **props}
      assert_empty BauplanUI.diagnose(node), overlay
      found = button(node, selector: "button.bpu-opener")
      assert_equal "button", found["type"], overlay
      target = found["commandfor"] || found["aria-controls"] || found["aria-describedby"]
      assert Nokogiri::HTML5.fragment(BauplanUI.render(node)).at_css("[id='#{target}']"), "#{overlay} has a target"
      assert_equal "show-modal", found["command"], overlay if %i[command dialog drawer sheet alert_dialog].include?(overlay)
    end
  end

  def test_discovery_reports_the_appearance
    {button_marker: :button, bare_marker: :bare, block_marker: :block}.each do |name, appearance|
      opener(name, appearance: appearance)
      assert_equal appearance, BauplanUI.registry.fetch(name.to_s)[:opener_appearance]
      compact = BauplanUI.contract(name, compact: true)
      assert_equal [true, appearance], compact.values_at(:opener, :opener_appearance)
      full = JSON.parse(JSON.generate(BauplanUI.contract))["components"].fetch(name.to_s)
      assert_equal appearance.to_s, full["opener_appearance"]
      refute_includes compact[:required].merge(compact[:optional]).keys, :appearance
    end
    refute BauplanUI.contract(:button, compact: true).key?(:opener_appearance)
  end

  def test_cli_discovery_reports_the_appearance
    Tempfile.create(["opener", ".rb"]) do |file|
      file.write('BauplanUI.register_opener(:cli_marker, appearance: :block) { |n| plain n[:label] }')
      file.close
      out, err, status = Open3.capture3(RbConfig.ruby, File.join(BauplanUI::ROOT, "bin/bauplan-ui"), "-r", file.path,
                                        "contract", "cli_marker", "--compact")
      assert status.success?, err
      assert_equal "block", JSON.parse(out)["opener_appearance"]
    end
  end

  def test_a_node_cannot_choose_the_appearance
    opener(:fixed_marker, appearance: :bare)
    node = TRIGGER.merge(ui: :fixed_marker)
    [{appearance: "block"}, {class: "wide"}, {style: "width:100%"}, {data: {"bpu-appearance" => "block"}}].each do |extra|
      assert_raises(BauplanUI::Invalid, extra.inspect) { BauplanUI.validate(node.merge(extra)) }
    end
    error = assert_raises(ArgumentError) { BauplanUI.register_opener(:own_marker, optional: {appearance: :text}) { |_| } }
    assert_match(/non-reserved/, error.message)
  end

  def test_an_unknown_appearance_registers_nothing
    [:wide, "bare", nil].each do |appearance|
      error = assert_raises(ArgumentError) { opener(:bad_marker, appearance: appearance) }
      assert_match(/:button, :bare, :block/, error.message)
      refute BauplanUI.registry.key?("bad_marker")
    end
  end
end
