# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../../lib/timbre_ui"

class RowsTest < Minitest::Test
  TABLE = {ui: :table, label: "Tracks", headers: [{label: "Track"}]}.freeze
  INDEX = {ui: :index, title: "Tracks", headers: ["Track"]}.freeze
  DATA = {ui: :data_table, label: "Tracks", columns: [{key: "track", label: "Track", filter: true}]}.freeze

  def html(node) = Nokogiri::HTML5.fragment(Timbre.render(node))

  def each_table
    [TABLE, INDEX, DATA].each do |base|
      cell = {ui: :text, text: "Afterglow"}
      yield base, [base == DATA ? {value: "A", content: cell} : cell]
    end
  end

  def test_mixed_rows_keep_table_semantics_and_native_controls
    each_table do |base, cells|
      link = {label: "Open <mix>", cells: cells, href: "#preview", frame: "track"}
      play = {label: "Play", cells: cells, action: "player#play"}
      doc = html(base.merge(rows: [cells, link, play, link.merge(disabled: true)]))
      plain, linked, active, off = doc.css("tbody tr")
      assert_nil plain["data-tmb-surface"]
      assert_empty plain.css("[data-tmb-primary]")
      [linked, active, off].each do |row|
        assert row.key?("data-tmb-surface")
        assert_nil row["tabindex"]
        assert_equal 1, row.css("[data-tmb-primary]").size
        assert row.element_children.first.element_children.first.key?("data-tmb-primary")
        assert_equal "Afterglow", row.at_css(".tmb-text").text
      end
      assert_equal "Open <mix>", linked.at_css('a[href="#preview"][data-turbo-frame=track]')["aria-label"]
      assert_equal "click->player#play", active.at_css("button[type=button]")["data-action"]
      assert off.at_css("button[disabled]")
      assert_empty off.css("[href], [data-action], [data-turbo-frame]")
    end
  end

  def test_row_headers_summary_and_mutation
    cells = [{ui: :text, text: "Take 2"}]
    remove = {label: "Remove take", href: "/takes/2", method: :delete, confirm: "Remove?", cells: cells}
    node = TABLE.merge(rows: [remove], summary: [cells])
    doc = html(node)
    action = doc.at_css("tbody th[scope=row] > button[data-tmb-method=delete]")
    assert_equal "/takes/2", action["data-tmb-url"]
    assert_equal "Remove?", action["data-tmb-question"]
    assert_empty doc.css("tfoot [data-tmb-surface], a")
    assert html(node.merge(row_headers: false)).at_css("tbody td > button[data-tmb-primary]")
  end

  def test_selection_and_filters_use_cell_values
    row = {label: "Open", href: "#preview", cells: [{value: "Track 1"}]}
    doc = html(DATA.merge(select_name: "tracks[]", row_key: "track", rows: [row, [{value: "Track 2"}]]))
    assert_equal ["", "Track 1", "Track 2"], doc.css("[data-tmb-filter] option").map { |o| o["value"] }
    assert_equal ["Track 1", "Track 2"], doc.css("[data-tmb-pick]").map { |o| o["value"] }
    assert_equal 1, doc.css("tbody [data-tmb-primary]").size
    assert doc.at_css("td.tmb-data-pick > a:first-child")
  end

  def test_row_shape_and_interaction_validation
    each_table do |base, cells|
      row = {label: "Open", href: "#preview", cells: cells}
      [row.except(:label), row.except(:href), row.merge(action: "player#play"), row.merge(cells: []),
        row.merge(cells: cells * 2), row.merge(method: :delete), row.merge(unknown: true)].each do |bad|
        error = assert_raises(Timbre::Invalid) { Timbre.validate(base.merge(rows: [cells, bad])) }
        assert_match(/\A\$\.rows\[1\]/, error.path)
      end
    end
  end

  def test_record_cell_errors_include_the_nested_path
    node = DATA.merge(columns: [{key: "plays", label: "Plays", type: "number"}],
      rows: [{label: "Open", href: "#preview", cells: [{value: "1,002"}]}])
    error = assert_raises(Timbre::Invalid) { Timbre.validate(ui: :stack, children: [node]) }
    assert_equal "$.children[0].rows[0].cells[0].value", error.path
  end
end
