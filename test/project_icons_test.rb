# frozen_string_literal: true
require "minitest/autorun"
require "json"
require "open3"
require "rbconfig"
require "tempfile"
require_relative "../lib/bauplan_ui"

class ProjectIconsTest < Minitest::Test
  PATH = "M4 4h16v16H4z M8 12h8"

  # Registration is global; put the previous hash back for the rest of the suite.
  def setup = @before = BauplanUI.icons
  def teardown = BauplanUI.instance_variable_set(:@icons, @before)

  def register(name = "plan-sheet", path: PATH) = BauplanUI.register_icon(name, path: path)

  def test_registration_extends_icons_without_touching_the_builtins
    assert_equal "plan-sheet", register
    assert_equal [["path", {"d" => PATH}]], BauplanUI.icons.fetch("plan-sheet")
    assert_equal BauplanUI::ICONS.fetch("plus"), BauplanUI.icons.fetch("plus")
    refute BauplanUI::ICONS.key?("plan-sheet")
    refute @before.key?("plan-sheet")
  end

  def test_icons_are_immutable_all_the_way_down
    path = PATH.dup
    register(path: path)
    path << " M0 0h1"
    entry = BauplanUI.icons.fetch("plan-sheet")
    assert_equal PATH, entry[0][1]["d"]
    [BauplanUI.icons, entry, entry[0], entry[0][1], entry[0][1]["d"],
     BauplanUI.icons.fetch("plus")[0][1], BauplanUI.icons.fetch("plus")[0][1]["d"]].each { |v| assert v.frozen?, v.inspect }
    assert_raises(FrozenError) { BauplanUI.icons["other"] = [] }
  end

  def test_names_must_be_canonical
    [nil, 3, "", "Plan", "plan_sheet", "-plan", "plan-", "plan--sheet", "1plan", "plan sheet",
     "plan\n", " plan", "plän", "plan\xff", "plan".encode("UTF-16LE")].each do |name|
      assert_raises(ArgumentError, name.inspect) { register(name) }
    end
    assert_equal @before, BauplanUI.icons
    assert_equal "plan-2x2", register(:"plan-2x2")
  end

  def test_duplicates_are_rejected_and_keep_the_original
    assert_raises(ArgumentError) { register("plus") }
    register
    ["plan-sheet", :"plan-sheet"].each do |name|
      error = assert_raises(ArgumentError) { register(name, path: "M0 0h1") }
      assert_match "duplicate icon plan-sheet", error.message
    end
    assert_equal PATH, BauplanUI.icons.dig("plan-sheet", 0, 1, "d")
  end

  def test_accepts_the_path_grammar
    ["M1 1L2 2", "m1,1 2,2", "M1-1.5.5.5", " \n M 1 1\n\tH 5 V 6 Z\n", "M0 0C1 1 2 2 3 3S4 4 5 5",
     "M0 0Q1 1 2 2T3 3", "M2 12a10 10 0 1020 0", "M2 12A10,10,0,0,1,22,12", "M1e1 2E-1l+3 .5",
     "M1 1zl2 2", "M5 5z", "M1 1h1 2 3"].each_with_index do |path, i|
      register("valid-#{i}", path: path)
    end
  end

  def test_rejects_malformed_paths_and_markup
    [nil, 12, ["M1 1h1"], "", "  ", "L1 1", "1 1", "M", "M1", "M1 1", "m1 1 M2 2", "M1 1 2", "M1 1L", "M1 1L2",
     "M,1 1h1", "M1,,1h1", "M1 1,h1", "M1 1h1,", "M1 1,2 2,", "M1 1h1.", "M1. 1h1", "M1 1h1..5", "M1 1h--1",
     "M1 1h1e", "M1 1h1e999", "M1 1hNaN", "M1 1hInfinity", "M1 1h0x1", "M1 1X2 2", "M1 1z1", "M1 1z,",
     "M0 0A1 1 0 2 0 3 3", "M0 0A-1 1 0 0 0 3 3", "M0 0A1 -1 0 0 0 3 3", "M0 0A1 1 0 0 0 3",
     "M0 0C1 1 2 2", "M1 1h1\v", "M1 1h1\u00a0", "M1 1h1\x00", "M1 1h1\xff",
     "<path d='M1 1h1'/>", "M1 1h1\"/><script>"].each do |path|
      assert_raises(ArgumentError, path.inspect) { register(path: path) }
    end
    assert_equal @before, BauplanUI.icons
  end

  def test_registered_icons_render_with_library_glyph_styling
    register
    button = ->(icon) { BauplanUI.render(ui: "button", label: "Open", icon: icon) }
    own, builtin = button.("plan-sheet")[/<svg.*?<\/svg>/m], button.("plus")[/<svg.*?<\/svg>/m]
    assert_equal builtin[/<svg[^>]*>/], own[/<svg[^>]*>/]
    assert_includes own, %(<path d="#{PATH}">)
    assert_equal own, button.(:"plan-sheet")[/<svg.*?<\/svg>/m]
  end

  def test_registered_icons_reach_validation_and_discovery
    node = {ui: "button", label: "Open", icon: "plan-sheet"}
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node) }
    register
    BauplanUI.validate(node)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.validate(node.merge(icon: "plan-shee")) }
    assert_match "Try plan-sheet", error.message
    assert_includes BauplanUI.contract[:icons], "plan-sheet"
    assert_includes BauplanUI.schema("button").dig("$defs", "Icon", "enum"), "plan-sheet"
  end

  def test_shipped_example_loads_through_the_cli
    cli = lambda do |*args, input: ""|
      out, err, status = Open3.capture3(RbConfig.ruby, File.join(BauplanUI::ROOT, "bin/bauplan-ui"),
        "-r", File.join(BauplanUI::ROOT, "examples/project_icon.rb"), *args, stdin_data: input)
      assert status.success?, out + err
      out
    end
    example = cli.("example", "section_reference")
    assert_includes cli.("render", input: example), "M2 13h20"
    assert_includes JSON.parse(cli.("contract"))["icons"], "section-mark"
    refute BauplanUI.icons.key?("section-mark"), "the example must not leak into this process"
  end
end
