# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../../lib/timbre_ui"

class DataModuleTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(__dir__, "../../catalog/data.json")))
  def html(node) = Nokogiri::HTML5.fragment(Timbre.render(node))
  def refute_node(pattern, node) = assert_match(pattern, assert_raises(Timbre::Invalid) { Timbre.render(node) }.message)

  def test_catalog_is_complete_and_clean
    assert_equal %w[table data_table chart calendar date_picker], CATALOG.keys
    CATALOG.each do |name, entry|
      [entry["example"], *entry["variants"].values].each do |node|
        assert_equal name, node["ui"]
        doc = html(node)
        assert_empty doc.css("[style]")
        doc.css("[class]").each { |el| el["class"].split.each { |c| assert_match(/\Atmb-/, c) } }
        ids = doc.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids
      end
    end
  end

  def test_table_semantics_and_shape
    doc = html(CATALOG["table"]["example"])
    assert_equal 4, doc.css("thead th[scope=col]").size
    assert_equal 4, doc.css("tbody th[scope=row], tfoot th[scope=row]").size
    refute_node(/expected 2 cells/, ui: "table", label: "A", headers: [{label: "A"}, {label: "B"}], rows: [[{ui: "text", text: "x"}]])
  end

  def test_data_table_contract
    base = {ui: "data_table", label: "A", columns: [{key: "a", label: "A", type: "number"}], rows: [[{value: "1200.5"}], [{value: ""}]]}
    doc = html(base)
    assert_equal ["1,200.5", "—No value"], doc.css("tbody td").map(&:text)
    refute_node(/plain number/, base.merge(rows: [[{value: "1,200"}]]))
    refute_node(/plain date/, base.merge(columns: [{key: "a", label: "A", type: "date"}], rows: [[{value: "2026-02-30"}]]))
    refute_node(/expected 1 cells/, base.merge(rows: [[{value: "1"}, {value: "2"}]]))
    refute_node(/data_table.sort.*Allowed: a/, base.merge(sort: "b"))
    refute_node(/unique/, base.merge(columns: [{key: "a", label: "A"}, {key: "a", label: "B"}]))
    refute_node(/row_key/, base.merge(select_name: "ids[]"))
    refute_node(/select_name/, base.merge(bulk_actions: [{ui: "button", label: "Go"}]))
  end

  def test_chart_contract
    base = {ui: "chart", label: "A", labels: %w[x y], series: [{name: "S", values: [1, 2]}]}
    refute_node(/expected 2 numbers, got 1/, base.merge(series: [{name: "S", values: [1]}]))
    refute_node(/negative/, base.merge(type: "donut", series: [{name: "S", values: [1, -2]}]))
    refute_node(/above zero/, base.merge(type: "donut", series: [{name: "S", values: [0, 0]}]))
    refute_node(/exactly one/, base.merge(type: "horizontal", series: [{name: "S", values: [1, 2]}] * 2))
    %w[bar stacked line area horizontal].each { |type| refute_includes Timbre.render(base.merge(type: type, series: [{name: "S", values: [0, 0]}])), "NaN" }
    assert_includes Timbre.render(base.merge(series: [{name: "S", values: [-1234.5, 2_500_000]}], prefix: "$")), "−$1,234.5"
    assert_includes Timbre.render(base.merge(labels: ["<b>"], series: [{name: "S", values: [0.1 + 0.2]}])), "&lt;b&gt;: S 0.3"
    assert_equal [0, 25, 50, 75, 100], Timbre::View.new({}).chart_scale(0, 100).map(&:to_i)
  end

  def test_calendar_boundaries_and_rules
    leap = html(ui: "calendar", label: "A", value: "2028-02-29", week_start: "sunday")
    days = leap.css("[data-tmb-day]")
    assert_equal 42, days.size
    assert_equal ["2028-01-30", "2028-03-11"], [days.first, days.last].map { |d| d["data-tmb-day"] }
    assert_equal ["2028-02-29"], leap.css('[aria-selected="true"] button').map { |d| d["data-tmb-day"] }
    assert_equal 1, leap.css('[data-tmb-day][tabindex="0"]').size
    range = html(ui: "calendar", label: "A", mode: "range", value: "2026-12-30", value_end: "2027-01-02")
    assert_equal %w[start middle middle end], range.css("[data-tmb-part]").map { |d| d["data-tmb-part"] }
    refute_node(/on or after min/, ui: "calendar", label: "A", min: "2026-02-01", max: "2026-01-01")
    refute_node(/on or after value/, ui: "date_picker", label: "A", mode: "range", value: "2026-02-02", value_end: "2026-02-01")
    refute_node(/requires mode range/, ui: "calendar", label: "A", name_end: "b")
    refute_node(/value/, ui: "calendar", label: "A", value: "2026-02-30")
  end

  def test_date_picker_is_a_native_labelled_field
    doc = html(ui: "date_picker", label: "Due", id: "due", name: "task[due]", required: true, error: "Pick one", data: {controller: "due"})
    input = doc.at_css("input[type=date]#due")
    assert_equal ["task[due]", "true", "due-help"], [input["name"], input["aria-invalid"], input["aria-describedby"]]
    assert_equal "due", doc.at_css("label")["for"]
    assert_equal "due", doc.at_css(".tmb-picker")["data-controller"]
    assert_equal doc.at_css("[popover]")["id"], doc.at_css("[popovertarget]")["popovertarget"]
  end
end
