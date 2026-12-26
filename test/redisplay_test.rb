# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class RedisplayTest < Minitest::Test
  OPTIONS = [{value: "draft", label: "Draft"}, {value: "published", label: "Published"}].freeze

  def fragment(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "r"))

  def invalid(path, **node)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node) }
    assert_includes error.message, path
  end

  def test_checkbox_and_switch_support_errors_hints_and_required_mark
    %i[checkbox switch].each do |kind|
      doc = fragment(ui: kind, id: "proj_#{kind}", label: "Publish now", name: "project[#{kind}]",
                     required: true, hint: "Visible immediately.", error: "Must be confirmed.")
      wrapper = doc.at_css("div.bpu-choice-field[data-kind=#{kind}]")
      assert wrapper, "#{kind} with error renders a choice-field wrapper"
      assert_equal %w[hidden checkbox], wrapper.css("input[name='project[#{kind}]']").map { |i| i["type"] }
      input = wrapper.at_css("label.bpu-choice[data-kind=#{kind}] > input#proj_#{kind}[type=checkbox][required][aria-invalid=true]")
      assert input
      kind == :switch ? assert_equal("switch", input["role"]) : assert_nil(input["role"])
      assert_equal "proj_#{kind}-hint proj_#{kind}-error", input["aria-describedby"]
      assert_equal "Visible immediately.", wrapper.at_css("small#proj_#{kind}-hint").text
      assert_equal "Must be confirmed.", wrapper.at_css("span#proj_#{kind}-error.bpu-form-help[data-error]").text
      assert_equal "*", wrapper.at_css("label .bpu-form-req[aria-hidden=true]").text

      hint_only = fragment(ui: kind, id: "h_#{kind}", label: "Notify", hint: "Email digest")
      refute hint_only.at_css(".bpu-choice-field")
      hint_input = hint_only.at_css("input#h_#{kind}")
      assert_nil hint_input["aria-invalid"]
      assert_equal "h_#{kind}-hint", hint_input["aria-describedby"]
      assert_equal "Email digest", hint_only.at_css("small#h_#{kind}-hint").text

      error_only = fragment(ui: kind, label: "Accept", error: "Required")
      err_input = error_only.at_css("input[type=checkbox][aria-invalid=true]")
      assert err_input["id"], "generated id wires aria-describedby when id is omitted"
      assert_equal "#{err_input['id']}-error", err_input["aria-describedby"]
      assert_equal "Required", error_only.at_css("##{err_input['id']}-error[data-error]").text

      plain = fragment(ui: kind, label: "Plain")
      refute plain.at_css(".bpu-choice-field, .bpu-form-req, [data-error]")
      assert_nil plain.at_css("input")["aria-describedby"]
      assert_nil plain.at_css("input")["aria-invalid"]
    end
  end

  def test_checkbox_and_switch_escape_untrusted_errors
    %i[checkbox switch].each do |kind|
      html = BauplanUI.render(ui: kind, label: "<b>Terms</b>", hint: "<i>Hint</i>", error: "<script>alert(1)</script>")
      refute_match(/<b>|<i>|<script>/, html)
    end
  end

  def test_core_catalog_checkbox_and_switch_variants_are_valid_and_accessible
    catalog = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/core.json")))
    %w[checkbox switch].each do |name|
      entry = catalog.fetch(name)
      assert entry.fetch("variants").key?("Error"), "#{name} should document an Error variant"
      [entry.fetch("example"), *entry.fetch("variants").values].each do |node|
        doc = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(JSON.generate(node)), scope: "core-#{name}"))
        assert_empty doc.css("[style]")
        ids = doc.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids
        doc.css("[aria-describedby]").each do |el|
          el["aria-describedby"].split.each { |id| assert_includes ids, id }
        end
      end
    end
  end

  def test_maxlength_redisplay_allowed_with_error_and_rejected_without_error
    long_value = "Sunset Drive Extended Mix"

    invalid("input.value", ui: :input, label: "Title", maxlength: 10, value: long_value)
    doc = fragment(ui: :input, id: "t", label: "Title", name: "track[title]", maxlength: 10, count: true,
                   value: long_value, error: "is too long (maximum is 10 characters)")
    input = doc.at_css("input#t[maxlength='10'][aria-invalid=true]")
    assert_equal long_value, input["value"]
    assert_equal "#{long_value.length}/10", doc.at_css("[data-bpu-count='10']").text
    assert_equal "is too long (maximum is 10 characters)", doc.at_css("##{input['aria-describedby']}").text

    invalid("textarea.value", ui: :textarea, label: "Notes", maxlength: 10, value: long_value)
    area = fragment(ui: :textarea, id: "n", label: "Notes", name: "track[notes]", maxlength: 10, count: true,
                    value: long_value, error: "is too long")
    ta = area.at_css("textarea#n[maxlength='10'][aria-invalid=true]")
    assert_equal long_value, ta.text
    assert_equal "#{long_value.length}/10", area.at_css("[data-bpu-count='10']").text

    invalid("input_group.value", ui: :input_group, label: "Slug", prefix: "/", maxlength: 10, value: long_value)
    group = fragment(ui: :input_group, id: "s", label: "Slug", name: "track[slug]", prefix: "/", maxlength: 10,
                     value: long_value, error: "is too long")
    g_input = group.at_css("input#s[maxlength='10'][aria-invalid=true]")
    assert_equal long_value, g_input["value"]
  end

  def test_native_select_empty_options_prevents_silent_clearing_and_keeps_strict_stale_values
    doc = fragment(ui: :native_select, id: "status", label: "Status", name: "project[status]", options: [],
                   required: true, hint: "Add a status first.", error: "cannot be blank")
    select = doc.at_css("select#status[name='project[status]'][disabled][required][aria-invalid=true]")
    assert select, "empty native_select is disabled so form submission does not silently clear it"
    assert_equal "No options available", select.at_css("option[value=''][selected][disabled]").text
    assert_equal ["Add a status first.", "cannot be blank"], select["aria-describedby"].split.map { |id| doc.at_css("##{id}").text }

    custom = fragment(ui: :native_select, label: "Category", name: "project[category_id]", options: [], empty: "No categories yet")
    assert_equal "No categories yet", custom.at_css("select[disabled] > option").text

    prompted = fragment(ui: :native_select, label: "Category", name: "project[category_id]", options: [], placeholder: "Pick one")
    assert_equal "Pick one", prompted.at_css("select[disabled] > option").text

    # Strict standalone stale value checks remain enforced
    invalid("native_select.value", ui: :native_select, label: "Status", options: [], value: "draft")
    invalid("native_select.value", ui: :native_select, label: "Status", options: OPTIONS, value: "archived")
    invalid("native_select.value", ui: :native_select, label: "Status", options: OPTIONS, value: "archived", error: "is invalid")
  end

  def test_multi_select_empty_options_prevents_silent_clearing_and_keeps_strict_stale_values
    pop = fragment(ui: :multi_select, id: "tags", label: "Tags", name: "project[tag_ids][]", options: [],
                   required: true, hint: "Create tags in settings.", error: "Select at least one tag")
    set = pop.at_css("fieldset#tags.bpu-multi-select[data-variant=popover][aria-invalid=true]")
    assert set
    assert_nil set["data-bpu-multi-select"]
    assert_nil set["data-bpu-required"]
    assert_empty set.css("input[type=hidden]"), "omits hidden blank input so submitting never silently clears associations"
    trigger = set.at_css("button#tags-trigger.bpu-multi-select-trigger[type=button][disabled]")
    assert trigger
    assert_nil trigger["popovertarget"]
    assert_equal "No options available", trigger.at_css("#tags-value[data-bpu-empty]").text
    assert_equal "Tags* No options available", trigger["aria-labelledby"].split.map { |id| pop.at_css("##{id}").text }.join(" ")
    assert_equal ["Create tags in settings.", "Select at least one tag"], trigger["aria-describedby"].split.map { |id| pop.at_css("##{id}").text }

    inline = fragment(ui: :multi_select, id: "genres", label: "Genres", name: "project[genre_ids][]", options: [],
                      variant: "inline", empty: "No genres created yet", include_hidden: true, values: [])
    iset = inline.at_css("fieldset#genres.bpu-multi-select[data-variant=inline]")
    assert iset
    assert_empty iset.css("input[type=hidden]")
    refute iset.at_css("button, input")
    assert_equal "No genres created yet", iset.at_css(".bpu-multi-select-panel > .bpu-multi-select-empty[role=status]").text

    # Strict standalone validation remains enforced
    invalid("multi_select.name", ui: :multi_select, label: "Tags", name: "project[tag_ids]", options: [])
    invalid("multi_select.values", ui: :multi_select, label: "Tags", name: "project[tag_ids][]", options: [], values: ["1"])
    invalid("multi_select.values", ui: :multi_select, label: "Tags", name: "project[tag_ids][]", options: OPTIONS, values: ["stale"])
    invalid("multi_select.values", ui: :multi_select, label: "Tags", name: "project[tag_ids][]", options: OPTIONS, values: ["stale"], error: "is invalid")
  end

  def test_error_summary_links_to_checkbox_and_switch_with_errors
    node = {ui: :stack, children: [
      {ui: :error_summary, id: "summary", title: "2 problems", errors: [
        {message: "Accept the terms", field: "project_terms"},
        {message: "Confirm visibility", field: "project_public"}
      ]},
      {ui: :checkbox, id: "project_terms", label: "Accept terms", name: "project[terms]", required: true, error: "Accept the terms"},
      {ui: :switch, id: "project_public", label: "Public project", name: "project[public]", required: true, error: "Confirm visibility"}
    ]}
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "err"))
    links = doc.css("#summary a")
    assert_equal %w[#project_terms #project_public], links.map { |a| a["href"] }
    assert_equal %w[checkbox checkbox], links.map { |a| doc.at_css(a["href"])["type"] }
  end
end
