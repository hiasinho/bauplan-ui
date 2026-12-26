# frozen_string_literal: true
require_relative "test_helper"

class OffensesTest < PluginTest
  # Each literal is wrong at runtime too, so a report here is never a matter of taste.
  STANDALONE = {
    inline_run_typo: ['{ui: :text, text: ["a ", {stong: "x"}]}', [[PROPERTY, "stong"]]],
    inline_link_typo: ['{ui: :text, text: [{label: "x", url: "/a"}]}', [[PROPERTY, "url"]]],
    inline_extra_key: ['{ui: :alert, title: "t", description: [{strong: "x", colour: "red"}]}', [[PROPERTY, "colour"]]],
    inline_label_strong_typo: ['{ui: :text, text: [{label: ["Read ", {stong: "guide"}], href: "/docs"}]}',
      [[PROPERTY, "stong"]]],
    inline_label_em_typo: ['{ui: :text, text: [{label: [{emm: "notes"}], href: "/docs"}]}', [[PROPERTY, "emm"]]],
    inline_label_extra_key: ['{ui: :text, text: [{label: [{strong: "guide", colour: "red"}], href: "/docs"}]}',
      [[PROPERTY, "colour"]]],
    inline_label_mixed_emphasis: ['{ui: :text, text: [{label: [{strong: "a", em: "b"}], href: "/docs"}]}',
      [[PROPERTY, "em"]]],
    inline_label_nested_link: ['{ui: :text, text: [{label: [{label: "inner", href: "/b"}], href: "/a"}]}',
      [[PROPERTY, "label"], [PROPERTY, "href"]]],
    inline_label_nested_link_extra_href: ['{ui: :text, text: [{label: [{strong: "inner", href: "/b"}], href: "/a"}]}',
      [[PROPERTY, "href"]]],
    inline_label_string_keys_typo: ['{"ui" => "text", "text" => [{"label" => [{"stong" => "x"}], "href" => "/a"}]}',
      [[PROPERTY, "stong"]]],
    inline_hint_control_typo: ['{ui: :input, label: "Email", hint: ["See ", {stong: "policy"}]}',
      [[PROPERTY, "stong"]]],
    inline_hint_checkbox_nested_link: ['{ui: :checkbox, label: "Accept", hint: ["Read ", {label: [{label: "terms", href: "/b"}], href: "/terms"}]}',
      [[PROPERTY, "label"], [PROPERTY, "href"]]],
    inline_hint_fieldset_typo: ['{ui: :fieldset, label: "Access", hint: [{label: [{emm: "roles"}], href: "/roles"}], children: []}',
      [[PROPERTY, "emm"]]],
    inline_hint_progress_typo: ['{ui: :progress, label: "Upload", value: 40, hint: [{label: "log", url: "/log"}]}',
      [[PROPERTY, "url"]]],
    inline_description_list_label_typo: ['{ui: :description_list, items: [{term: "Docs", ' \
      'value: [{label: [{stong: "guide"}], href: "/docs"}]}]}', [[PROPERTY, "stong"]]],
    unknown_component: ['{ui: :buton, label: "Save"}', [[COMPONENT, "buton"]]],
    unknown_component_string: ['{"ui" => "buton", "label" => "Save"}', [[COMPONENT, "buton"]]],
    unknown_property: ['{ui: :button, label: "Save", colour: "red"}', [[PROPERTY, "colour"]]],
    unknown_property_string_keys: ['{"ui" => "button", "label" => "Save", "colour" => "red"}', [[PROPERTY, "colour"]]],
    binding_key_on_non_control: ['{ui: :badge, label: "New", colour: :red}', [[PROPERTY, "colour"]]],
    enum_symbol: ['{ui: :button, label: "Save", variant: :loud}', [[VALUE, "button.variant"]]],
    enum_string: ['{ui: :button, label: "Save", variant: "loud"}', [[VALUE, "button.variant"]]],
    enum_string_keys: ['{"ui" => "button", "label" => "Save", "variant" => "loud"}', [[VALUE, "button.variant"]]],
    enum_number: ['{ui: :button, label: "Save", size: 3}', [[VALUE, "button.size"]]],
    numeric_enum: ['{ui: :grid, columns: 9, children: []}', [[VALUE, "grid.columns"]]],
    bool_string: ['{ui: :button, label: "Save", loading: "true"}', [[VALUE, "button.loading"]]],
    bool_symbol: ['{ui: :button, label: "Save", disabled: :yes}', [[VALUE, "button.disabled"]]],
    bool_integer: ['{ui: :button, label: "Save", full: 1}', [[VALUE, "button.full"]]],
    several_in_one: ['{ui: :button, label: "Save", colour: "red", variant: :loud, loading: "no"}',
      [[PROPERTY, "colour"], [VALUE, "button.variant"], [VALUE, "button.loading"]]],
    slot_child: ['{ui: :stack, children: [{ui: :badge, label: "a"}, {ui: :badge, label: "b", tone: :pink}]}', [[VALUE, "badge.tone"]]],
    deep_children: ['{ui: :stack, children: [{ui: :card, children: [{ui: :cluster, children: [{ui: :buton, label: "x"}]}]}]}',
      [[COMPONENT, "buton"]]],
    named_slots: ['{ui: :card, title: "t", children: [], actions: [{ui: :button, label: "a", variant: :loud}], ' \
      'footer: [{ui: :button, label: "b", colour: 1}]}', [[VALUE, "button.variant"], [PROPERTY, "colour"]]],
    node_slot: ['{ui: :dialog, title: "t", children: [], trigger: {ui: :button, label: "Open", variant: :loud}}', [[VALUE, "button.variant"]]],
    table_header_record: ['{ui: :table, label: "Rooms", headers: [{label: "Name", align: :middle}], rows: []}', [[VALUE, "align"]]],
    record_unknown_key: ['{ui: :table, label: "Rooms", headers: [{label: "Name", colour: "red"}], rows: []}', [[PROPERTY, "colour"]]],
    table_cell_node: ['{ui: :table, label: "Rooms", headers: [{label: "Name"}], rows: [[{ui: :badge, label: "x", tone: :pink}]]}',
      [[VALUE, "badge.tone"]]],
    data_column_record: ['{ui: :data_table, label: "Loans", columns: [{key: "a", label: "A", type: :money}], rows: []}',
      [[VALUE, "type"]]],
    menu_item_record: ['{ui: :dropdown_menu, trigger: {ui: :button, label: "More"}, ' \
      'items: [{label: "Archive", action: "a#b", checked: "yes"}, {label: "Copy", action: "a#c", colour: "red"}]}',
      [[VALUE, "checked"], [PROPERTY, "colour"]]]
  }.freeze

  def test_runtime_rejects_every_reported_literal
    STANDALONE.each_value { |literal, _| runtime_invalid!(literal) }
  end

  def test_render_reports_each_cop
    assert_offenses STANDALONE.transform_values { |literal, expected| ["BauplanUI.render(#{literal})", expected] }
  end

  def test_every_public_boundary
    bad = '{ui: :button, label: "Save", variant: :loud}'
    keywords = 'ui: :button, label: "Save", variant: :loud'
    expected = [[VALUE, "button.variant"]]
    sources = {
      render_hash: "BauplanUI.render(#{bad})",
      render_keywords: "BauplanUI.render(#{keywords})",
      render_keywords_scope: "BauplanUI.render(#{keywords}, scope: \"row\")",
      render_top_level: "::BauplanUI.render(#{bad}, scope: \"row\")",
      validate_hash: "BauplanUI.validate(#{bad})",
      validate_path: "::BauplanUI.validate(#{bad}, \"$.page\")",
      validate_keywords: "BauplanUI.validate(#{keywords}, allowed: [:action])",
      helper_hash: "bauplan_ui(#{bad})",
      helper_keywords: "bauplan_ui #{keywords}",
      helper_scope: "bauplan_ui(#{bad}, scope: @record)",
      helper_self: "self.bauplan_ui(#{bad})",
      form_helper: "bauplan_ui_form(#{bad}, model: @room, url: \"/rooms\")",
      builder_hash: "form_with(model: @room) { |f| f.bauplan_ui(#{bad}) }",
      builder_keywords: "form_with(model: @room) { |form| form.bauplan_ui(#{keywords}) }",
      phlex_method: "class Toolbar\n  def view_template\n    raw safe(BauplanUI.render(#{bad}))\n  end\nend"
    }
    assert_offenses sources.transform_values { |source| [source, expected] }
  end

  def test_bound_form_trees_are_still_checked
    assert_offenses({
      upload: ['f.bauplan_ui(ui: :file_upload, attribute: :file, direct_upload: "yes")', [[VALUE, "file_upload.direct_upload"]]],
      control: ['bauplan_ui_form({ui: :input, attribute: :name, type: :telephone}, model: @room)', [[VALUE, "input.type"]]],
      builder: ['f.bauplan_ui(ui: :checkbox, attribute: :active, colour: "red")', [[PROPERTY, "colour"]]],
      nested_template: ['bauplan_ui_form({ui: :stack, children: [{ui: :fields_for, association: :rooms, ' \
        'children: [{ui: :input, attribute: :title, size: :huge}]}]}, model: @project)', [[VALUE, "input.size"]]],
      bound_hint_label_typo: ['f.bauplan_ui(ui: :input, attribute: :email, hint: [{label: [{stong: "guide"}], href: "/docs"}])',
        [[PROPERTY, "stong"]]],
      bound_select_hint_nested_link: ['bauplan_ui_form({ui: :select, attribute: :role, options: @roles, ' \
        'hint: [{label: [{label: "inner", href: "/b"}], href: "/a"}]}, model: @room)',
        [[PROPERTY, "label"], [PROPERTY, "href"]]]
    })
  end

  def test_literal_siblings_of_dynamic_parts_are_still_checked
    assert_offenses({
      dynamic_sibling: ['bauplan_ui(ui: :stack, children: [header_node, {ui: :badge, label: "x", tone: :pink}])', [[VALUE, "badge.tone"]]],
      dynamic_value_beside_bad: ['bauplan_ui(ui: :button, label: t(".save"), variant: :loud)', [[VALUE, "button.variant"]]],
      dynamic_value_beside_unknown: ['bauplan_ui(ui: :button, label: @label, colour: "red")', [[PROPERTY, "colour"]]],
      dynamic_sibling_in_inline_label: ['bauplan_ui(ui: :text, text: [{label: [prefix, {stong: "x"}], href: path}])',
        [[PROPERTY, "stong"]]]
    })
  end

  # Offenses must point into the offending pair, on its own line, so editors and
  # `rubocop:disable` comments land where the author has to make the change.
  def test_locations_point_at_the_offending_pair
    source = <<~RUBY
      class RoomsHelper
        def toolbar
          bauplan_ui(
            ui: :stack,
            children: [
              {
                ui: :buton,
                label: "Save"
              },
              {
                ui: :button,
                label: "Cancel",
                colour: "red",
                variant: :loud
              }
            ]
          )
        end
      end
    RUBY
    inline_source = <<~RUBY
      bauplan_ui(
        ui: :input,
        label: "Email",
        hint: [
          "Read ",
          {
            label: [
              "the ",
              {stong: "policy"}
            ],
            href: "/policy"
          }
        ]
      )
    RUBY
    results = lint({located: source, inline_label: inline_source})
    offenses = results.fetch(:located)
    {COMPONENT => "ui: :buton", PROPERTY => 'colour: "red"', VALUE => "variant: :loud"}.each do |cop, pair|
      line = source.lines.index { |text| text.include?(pair) }
      from = source.lines[line].index(pair)
      found = offenses.select { |o| o["cop_name"] == cop }
      assert_equal 1, found.size, summarize(offenses).join("\n")
      location = found.first.fetch("location")
      assert_equal [line + 1, line + 1], location.values_at("start_line", "last_line"), "#{cop} line"
      assert_operator location["start_column"], :>=, from + 1, "#{cop} starts before #{pair}"
      assert_operator location["last_column"], :<=, from + pair.length, "#{cop} ends after #{pair}"
    end
    assert_equal 3, offenses.size, summarize(offenses).join("\n")

    inline_offenses = results.fetch(:inline_label)
    assert_equal 1, inline_offenses.size, summarize(inline_offenses).join("\n")
    pair = 'stong: "policy"'
    line = inline_source.lines.index { |text| text.include?(pair) }
    from = inline_source.lines[line].index(pair)
    location = inline_offenses.first.fetch("location")
    assert_equal [line + 1, line + 1], location.values_at("start_line", "last_line")
    assert_operator location["start_column"], :>=, from + 1
    assert_operator location["last_column"], :<=, from + pair.length
  end

  # The registry is the truth: no component or enum may be missed by a hand-kept list.
  def test_every_registered_component_follows_the_registry
    wrong, right = {}, {}
    BauplanUI.registry.each do |name, spec|
      props = spec[:required].merge(spec[:optional])
      wrong[:"#{name}_property"] = ["BauplanUI.render(ui: :#{name}, zz_nope: 1)", [[PROPERTY, "zz_nope"]]]
      props.each do |key, type|
        if type.is_a?(Array)
          wrong[:"#{name}_#{key}_enum"] = ["BauplanUI.render(ui: :#{name}, #{key}: :zz_nope)", [[VALUE, "#{name}.#{key}"]]]
          type.each_with_index do |choice, i|
            right[:"#{name}_#{key}_#{i}"] = "BauplanUI.render(ui: :#{name}, #{key}: #{choice.inspect})\n" \
              "BauplanUI.render(ui: :#{name}, #{key}: #{choice.to_sym.inspect})"
          end
        elsif type == :bool
          wrong[:"#{name}_#{key}_bool"] = ["BauplanUI.render(ui: :#{name}, #{key}: \"zz_nope\")", [[VALUE, "#{name}.#{key}"]]]
          right[:"#{name}_#{key}_bools"] = "BauplanUI.render(ui: :#{name}, #{key}: true)\nBauplanUI.render(ui: :#{name}, #{key}: false)"
        elsif type == :inline
          wrong[:"#{name}_#{key}_inline"] = [
            "BauplanUI.render(ui: :#{name}, #{key}: [{label: [{stong: \"x\"}], href: \"/a\"}])",
            [[PROPERTY, "#{name}.#{key}.label"]]
          ]
          right[:"#{name}_#{key}_inline"] =
            "BauplanUI.render(ui: :#{name}, #{key}: [\"a \", {strong: \"b\"}, {label: [\"c \", {em: \"d\"}], href: \"/x\"}])"
        end
      end
    end
    assert_offenses wrong
    assert_clean right
  end
end
