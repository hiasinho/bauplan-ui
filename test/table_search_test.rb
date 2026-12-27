# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

class TableSearchTest < Minitest::Test
  def test_search_overrides_are_escaped_and_independent_of_values
    words = %q{A&B"><em>Studio</em>}
    table = {ui: :data_table, label: "Members",
      columns: [{key: "name", label: "Name", searchable: true},
                {key: "role", label: "Role", searchable: false, filter: true}],
      rows: [{label: "View Ari", href: "/members/1",
              cells: [{value: "Ari", search_text: words}, {value: "Owner", search_text: "Ignored"}]},
             [{value: "Nia", search_text: ""}, {value: "Member"}],
             [{value: "Jay"}, {value: "Guest"}]]}
    json = JSON.parse(JSON.generate(table))
    assert_empty BauplanUI.diagnose(json)
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(json))
    cells = doc.css("tbody td")
    assert_equal [words, "", "", "", nil, ""], cells.map { |td| td["data-bpu-search-text"] }
    assert_equal %w[Ari Owner Nia Member Jay Guest], cells.map(&:text)
    assert_equal cells.map(&:text), cells.map { |td| td["data-bpu-value"] }
    assert_empty doc.css("em")
    assert_includes doc.css("[data-bpu-filter] option").map(&:text), "Owner"
  end

  def test_types_on_columns_and_both_row_shapes
    table = {ui: :data_table, label: "Members", columns: [{key: "name", label: "Name", searchable: "false"}],
      rows: [[{value: "Ari", search_text: 1}],
             {label: "View Nia", href: "/members/2", cells: [{value: "Nia", search_text: false}]}]}
    assert_equal %w[$.columns[0].searchable $.rows[0][0].search_text $.rows[1].cells[0].search_text],
      BauplanUI.diagnose(table).map { |issue| issue[:path] }
  end
end
