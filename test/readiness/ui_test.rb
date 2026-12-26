# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "open3"
require "json"
require "action_view"
require "action_view/helpers"
require_relative "ui"

class CapacityMeterTest < Minitest::Test
  ROOT = File.expand_path("../..", __dir__)
  SEATS = {ui: "capacity_meter", label: "Seats", total: 240, unit: "seats",
           segments: [{label: "Occupied", value: 142}, {label: "Reserved", value: 44}]}.freeze

  def meter(**changes) = SEATS.merge(changes)
  def doc(node, **options) = Nokogiri::HTML5.fragment(BauplanUI.render(node, **options))
  def legend(document) = document.css(".bpu-capacity-legend > div").map { |row| row.css("dt, dd > *").map(&:text) }
  def widths(document) = document.css("rect.bpu-capacity-segment").map { |rect| [rect["x"], rect["width"]] }

  def assert_invalid(node, path, pattern)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node) }
    assert_equal path, error.path
    assert_match pattern, error.detail
  end

  def test_metadata_is_discoverable_and_the_example_runs
    entry = BauplanUI.contract("capacity_meter", compact: true)
    assert_equal "capacity_meter", entry[:name]
    assert_equal :content, entry[:kind]
    assert_equal false, entry[:enhanced]
    assert_match(/capacity/i, entry.fetch(:description))
    assert_match(/capacity/i, BauplanUI.summaries.fetch("capacity_meter")[:summary])
    assert BauplanUI.render(BauplanUI.example("capacity_meter"))
  end

  def test_reading_geometry_and_list_agree
    document = doc(meter)
    figure = document.at_css("figure.bpu-capacity")
    assert_equal "Seats", document.at_css("##{figure['aria-labelledby']}").text
    assert_equal "within", figure["data-bpu-state"]
    assert_equal "186 of 240 seats", document.at_css(".bpu-capacity-reading > span").text
    assert_equal "78% allocated", document.at_css(".bpu-capacity-status").text
    assert_equal [["0.0%", "59.167%"], ["59.167%", "18.333%"]], widths(document)
    assert_equal [%w[Occupied 142 59%], %w[Reserved 44 19%], %w[Free 54 22%]], legend(document)
    document.css("svg").each { |svg| assert_equal "true", svg["aria-hidden"] }
    assert_empty document.css("[style], script, [tabindex]")
  end

  def test_json_input_and_warehouse_numbers
    node = {ui: "capacity_meter", label: "Bay C", total: 16000, unit: "pallets", remainder_label: "Open",
            limit: 13600, limit_label: "Safe fill line",
            segments: [{label: "Stored", value: 12400.5}, {label: "Inbound", value: 1800, tone: "warning"}]}
    document = doc(JSON.parse(JSON.generate(node)))
    assert_equal "limit", document.at_css("figure")["data-bpu-state"]
    assert_equal "14,200.5 of 16,000 pallets", document.at_css(".bpu-capacity-reading > span").text
    assert_equal %w[Open 1,799.5 11%], legend(document).last
    assert_equal "Safe fill line: 13,600 pallets", document.at_css(".bpu-capacity-limit span").text
    assert_equal "Exceeded by 600.5 pallets", document.at_css(".bpu-capacity-limit strong").text
    assert_equal "85.0%", document.at_css(".bpu-capacity-rail > line.bpu-capacity-threshold")["x1"]
    assert_equal "warning", document.css("pattern").last["data-bpu-tone"]
    assert_equal "400 seats of headroom", doc(meter(total: 1000, limit: 586)).at_css(".bpu-capacity-limit strong").text
  end

  def test_legend_and_headline_agree_for_partial_seats
    [[4, 1], [3, 0], [1, 1]].each do |active, invited|
      document = doc(meter(total: 8, segments: [{label: "Active", value: active}, {label: "Invited", value: invited}]))
      percentages = legend(document).map { |row| row.last.to_i }
      assert_equal 100, percentages.sum
      assert_equal document.at_css(".bpu-capacity-status").text.to_i, percentages[0, 2].sum
    end
  end

  def test_exact_decimals_and_honest_percentages
    document = doc(meter(total: 0.3, segments: [{label: "A", value: 0.1}, {label: "B", value: 0.2}]))
    assert_equal "100% allocated", document.at_css(".bpu-capacity-status").text
    assert_equal %w[Free 0 0%], legend(document).last

    document = doc(meter(total: 100_000, segments: [{label: "Held", value: 1}, {label: "Sold", value: 99_600}]))
    assert_equal [%w[Held 1 <1%], %w[Sold 99,600 >99%], %w[Free 399 <1%]], legend(document)
    assert_equal 1, document.css("line.bpu-capacity-sliver").size

    empty = doc(meter(segments: [{label: "Occupied", value: 0}]))
    assert_empty widths(empty)
    assert_equal %w[Free 240 100%], legend(empty).last
  end

  def test_long_readings_can_break_between_thousands_without_changing_the_amount
    document = doc(meter(total: CapacityMeter::MAX, segments: [{label: "Sold", value: 999_999_999_999.25}]))
    document.css(".bpu-capacity-reading b, .bpu-capacity-legend dd b").first(2).each do |amount|
      assert_equal "999,999,999,999.25", amount.text
      assert_equal ["999,", "999,", "999,", "999.25"], amount.children.select(&:text?).map(&:text)
    end
    assert_equal ">99% allocated", document.at_css(".bpu-capacity-status").text
    assert_equal %w[Free 0.75 <1%], legend(document).last
  end

  def test_overbooking_is_an_error_until_declared
    full = [{label: "Occupied", value: 230}, {label: "Reserved", value: 22}]
    assert_invalid meter(segments: full), "$.segments", /add up to 252, more than total 240.*overflow: "show"/
    assert_invalid({ui: "stack", children: [meter(segments: full)]}, "$.children[0].segments", /more than total/)

    document = doc(meter(segments: full, overflow: "show", limit: 220))
    assert_equal "over", document.at_css("figure")["data-bpu-state"]
    assert_equal "Over capacity by 12 seats", document.at_css(".bpu-capacity-status").text
    assert_equal %w[Free 0 0%], legend(document).last
    assert_equal "252", document.css(".bpu-capacity-scale span").last.text
    assert_equal "95.238%", document.at_css("line.bpu-capacity-full")["x1"]
    assert_equal "4.762%", document.at_css("rect.bpu-capacity-excess")["width"]
    assert_equal "87.302%", document.at_css(".bpu-capacity-rail > line.bpu-capacity-threshold")["x1"]
  end

  def test_cross_checks_and_typed_props
    assert_invalid meter(limit: 241), "$.limit", /cannot exceed total 240/
    assert_invalid meter(limit_label: "Cap"), "$.limit_label", /requires limit/
    assert_invalid meter(segments: [{label: "A", value: 1}, {label: "A", value: 2}]), "$.segments", /unique/
    assert_invalid meter(segments: [{label: "Free", value: 1}]), "$.segments", /remainder label "Free"/
    assert_invalid meter(segments: (1..6).map { |i| {label: "S#{i}", value: 1} }), "$.segments", /at most 5/
    [{total: 0}, {total: "240"}, {total: Float::INFINITY}, {segments: []}, {segments: [{label: "A", value: -1}]},
     {segments: [{label: " ", value: 1}]}, {segments: [{label: "A", value: 1, tone: "blue"}]},
     {overflow: "hide"}, {color: "red"}, {actions: [{ui: "text", text: "no"}]}].each do |bad|
      assert_raises(BauplanUI::Invalid, bad.inspect) { BauplanUI.render(meter(**bad)) }
    end
  end

  def test_diagnostics_schema_and_lint
    issues = BauplanUI.diagnose(ui: "stack", children: [meter(limit: 999), meter(color: 1)])
    assert_equal %w[$.children[0].limit $.children[1].color], issues.map { |issue| issue[:path] }.sort
    assert JSON.generate(BauplanUI.schema("capacity_meter")).include?("overflow")

    page = {ui: "stack", children: [meter(id: "seats", limit: 200), meter, {ui: "card", children: [meter]},
                                    {ui: "text", text: "clash", id: "bpu-root-1-fill-1"}]}
    assert_empty BauplanUI.lint(page, document: true)
    ids = doc(page).css("[id]").map { |el| el["id"] }
    assert_equal ids.uniq, ids
    assert_includes ids, "seats-title"
  end

  def test_text_is_escaped_and_slots_and_forwarding_work
    hostile = %(<img src=x onerror=alert(1)> "&amp;")
    document = doc(meter(label: hostile, description: hostile, unit: hostile, data: {"room" => "7"},
      actions: [{ui: "button", label: "Manage", action: "rooms#open"}],
      segments: [{label: hostile, value: 1}]))
    assert_empty document.css("img")
    assert_equal hostile, document.at_css("strong").text
    assert_equal "7", document.at_css("figure")["data-room"]
    assert document.at_css('figcaption button[data-action="click->rooms#open"]')
  end

  def test_rails_view_scopes_repeated_meters
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    html = view.render(inline: "<%= bauplan_ui(node) %><%= bauplan_ui(node) %>", locals: {node: meter})
    ids = Nokogiri::HTML5.fragment(html).css("[id]").map { |el| el["id"] }
    assert_equal ids.uniq, ids
  end

  def test_stylesheet_uses_only_its_own_selectors_and_public_tokens
    css = File.read(File.join(__dir__, "ui.css")).gsub(%r{/\*.*?\*/}m, "").sub("@layer bauplan_ui.patterns", "")
    classes = css.scan(/\.([a-zA-Z][\w-]*)/).flatten.uniq
    assert_empty classes.grep_v(/\Abpu(-capacity(-[a-z]+)?)?\z/)
    tokens = css.scan(/var\((--[\w-]+)/).flatten.uniq - ["--meter-tone"]
    tokens.each { |token| assert_includes BauplanUI.component_tokens.keys, token }
    refute_match(/#\h{3,8}\b/, css)
  end

  def test_cli_discovery_and_machine_repair
    run = ->(*args, input: "") { Open3.capture3(Gem.ruby, "bin/bauplan-ui", "-r", "test/readiness/ui.rb", *args, stdin_data: input, chdir: ROOT) }
    out, err, status = run.("contract", "capacity_meter", "--compact")
    assert status.success?, err
    assert_equal "capacity_meter", JSON.parse(out).fetch("name")
    refute JSON.parse(out).key?("components")

    example, err, status = run.("example", "capacity_meter")
    assert status.success?, err
    html, err, status = run.("render", input: example)
    assert status.success?, err
    assert_includes html, "bpu-capacity-rail"

    out, _, status = run.("check", "--all", input: JSON.generate(meter(limit: 500)))
    refute status.success?
    assert_equal "$.limit", JSON.parse(out).fetch("issues").first.fetch("path")
  end
end
