# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../../lib/bauplan_ui"

class FormsTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/forms.json")))
  NODES = %w[input hidden_field textarea label native_select input_group input_otp radio_group slider toggle toggle_group button_group combobox].freeze
  OPTIONS = [{value: "wav", label: "WAV"}, {value: "flac", label: "FLAC"}].freeze

  def fragment(**node) = Nokogiri::HTML5.fragment(BauplanUI.render(node, scope: "t"))

  def invalid(path, **node)
    error = assert_raises(BauplanUI::Invalid) { BauplanUI.render(node) }
    assert_includes error.message, path
  end

  def test_every_node_is_registered_and_documented
    assert_equal NODES.sort, CATALOG.keys.sort
    NODES.each do |name|
      assert BauplanUI.registry.key?(name), "#{name} is not registered"
      entry = CATALOG.fetch(name)
      assert_equal name, entry.fetch("example").fetch("ui")
      %w[description notes].each { |key| refute_empty entry.fetch(key).strip }
      refute_empty entry.fetch("variants")
    end
  end

  def test_catalog_renders_closed_accessible_markup
    CATALOG.each do |name, entry|
      [entry.fetch("example"), *entry.fetch("variants").values].each do |node|
        doc = Nokogiri::HTML5.fragment(BauplanUI.render(JSON.parse(JSON.generate(node)), scope: "demo"))
        assert doc.at_css("[class^=bpu-]"), "#{name} rendered nothing"
        assert_empty doc.css("[style]")
        doc.css("[class]").each { |el| el["class"].split.each { |token| assert_match(/\Abpu-/, token) } }
        ids = doc.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids, "#{name} repeats an id"
        %w[for aria-controls aria-describedby aria-labelledby list].each do |attr|
          doc.css("[#{attr}]").each do |el|
            el[attr].split.each { |id| assert_includes ids, id, "#{name} #{attr} points nowhere" }
          end
        end
        doc.css("input:not([type=hidden]),select,textarea").each do |control|
          named = doc.at_css("label[for='#{control['id']}']") || control.ancestors("label").first || control["aria-label"]
          assert named, "#{name} has an unnamed control"
        end
        doc.css("fieldset").each { |set| assert set.at_css("> legend"), "#{name} fieldset needs a legend" }
        doc.css("button").each { |button| assert_equal "button", button["type"] unless button["type"] == "submit" }
      end
    end
  end

  def test_untrusted_text_is_escaped
    html = BauplanUI.render(ui: :combobox, label: "<b>Who</b>", options: [{value: "a\"b", label: "<img src=x>", hint: "<i>x</i>"}])
    refute_match(/<b>|<img src=x>|<i>/, html)
    html = BauplanUI.render(ui: :textarea, label: "Notes", value: "</textarea><script>1</script>")
    refute_includes html, "<script>"
  end

  def test_typed_props_are_rejected_with_paths
    invalid("$.size", ui: :input, label: "Title", size: "xl")
    invalid("$.type", ui: :input, label: "Title", type: "range")
    invalid("$.maxlength", ui: :input, label: "Title", count: true)
    invalid("$.value", ui: :input, label: "Stems", type: "file", value: "a.wav")
    invalid("$.rows", ui: :textarea, label: "Notes", rows: 1)
    invalid("$.length", ui: :input_otp, label: "Code", length: 9)
    invalid("$.options[0].colour", ui: :radio_group, label: "Format", name: "f", options: [{value: "a", label: "A", colour: "red"}])
    invalid("$.options[0]", ui: :native_select, label: "Format", options: [nil])
    invalid("$.children", ui: :button_group, label: "Transport", children: [])
    invalid("$.children[0]", ui: :button_group, label: "Transport", children: [{ui: :input, label: "Title"}])
    invalid("$.icon", ui: :toggle, label: "Mute", icon_only: true)
    invalid("$.type", ui: :input_group, label: "Key", reveal: true)
  end

  def test_cross_field_rules_are_checked_before_markup
    invalid("slider.value", ui: :slider, label: "Gain", min: -60, max: 6, value: 12)
    invalid("slider.max", ui: :slider, label: "Gain", min: 0, max: 0)
    invalid("slider.step", ui: :slider, label: "Gain", step: 0)
    invalid("native_select.value", ui: :native_select, label: "Format", options: OPTIONS, value: "mp3")
    invalid("radio_group.options", ui: :radio_group, label: "Format", name: "f", options: OPTIONS + [OPTIONS.first])
    invalid("radio_group.value", ui: :radio_group, label: "Format", name: "f", options: OPTIONS, value: "ogg")
    invalid("combobox.value", ui: :combobox, label: "Format", options: OPTIONS, value: "ogg")
    invalid("toggle_group.values", ui: :toggle_group, label: "Format", name: "f", options: OPTIONS, values: ["wav"])
    invalid("toggle_group.value", ui: :toggle_group, label: "Format", name: "f[]", type: "multiple", options: OPTIONS, value: "wav")
    invalid("toggle_group.values", ui: :toggle_group, label: "Format", name: "f[]", type: "multiple", options: OPTIONS, values: ["ogg"])
    invalid("toggle_group.icon_only", ui: :toggle_group, label: "Format", name: "f", options: OPTIONS, icon_only: true)
    invalid("input_group.prefix", ui: :input_group, label: "Slug")
    invalid("input_group.reveal", ui: :input_group, label: "Slug", type: "text", reveal: true)
    invalid("input_otp.value", ui: :input_otp, label: "Code", value: "12ab")
    invalid("input_otp.group", ui: :input_otp, label: "Code", length: 6, group: 4)
    invalid("input.value", ui: :input, label: "Title", maxlength: 3, value: "Sunset")
    invalid("input.accept", ui: :input, label: "Title", accept: "audio/wav")
  end

  def test_fields_wire_label_help_and_constraints
    doc = fragment(ui: :input, label: "Tempo", name: "bpm", type: "number", min: "40", max: "240", hint: "Beats per minute",
                   error: "Too fast", required: true, suggestions: %w[90 120])
    input = doc.at_css("input[type=number][name=bpm][required][min='40'][max='240'][aria-invalid=true]")
    assert_equal "Tempo*", doc.at_css("label[for='#{input['id']}']").text
    assert_equal ["Beats per minute", "Too fast"], input["aria-describedby"].split.map { |id| doc.at_css("##{id}").text }
    assert_equal %w[90 120], doc.css("datalist##{input['list']} option").map { |o| o["value"] }

    area = fragment(ui: :textarea, label: "Notes", value: "Tape", maxlength: 280, count: true, resize: "auto")
    assert_equal "Tape", area.at_css("textarea[maxlength='280'][data-resize=auto]").text
    assert_equal "4/280", area.at_css("[data-bpu-count='280']").text

    label = fragment(ui: :label, text: "Output", for: "out", required: true)
    assert_equal "out", label.at_css("label.bpu-label")["for"]
    assert_equal "span", fragment(ui: :label, text: "Output", id: "cap").at_css("#cap").name
  end

  def test_native_select_groups_and_prompt
    doc = fragment(ui: :native_select, label: "Rate", name: "rate", required: true, placeholder: "Choose",
                   options: [{value: "44", label: "44.1", group: "Standard"}, {value: "48", label: "48", group: "Standard"},
                             {value: "96", label: "96", group: "High", disabled: true}, {value: "x", label: "Other"}])
    assert_equal %w[Standard High], doc.css("optgroup").map { |g| g["label"] }
    assert doc.at_css("select[required] > option[value=''][selected][disabled]")
    assert doc.at_css("optgroup[label=High] option[value='96'][disabled]")
    assert doc.at_css("select > option[value=x]")
    chosen = fragment(ui: :native_select, label: "Rate", value: "48", options: [{value: "44", label: "44.1"}, {value: "48", label: "48"}])
    assert_equal ["48"], chosen.css("option[selected]").map { |o| o["value"] }
  end

  def test_choices_submit_natively
    toggle = fragment(ui: :toggle, label: "Solo", name: "channel[solo]", pressed: true)
    assert_equal %w[hidden checkbox], toggle.css("input[name='channel[solo]']").map { |i| i["type"] }
    assert_equal %w[0 1], toggle.css("input").map { |i| i["value"] }
    assert toggle.at_css("label.bpu-toggle > input[checked] + .bpu-btn")
    refute fragment(ui: :toggle, label: "Tag", name: "tags[]").at_css("[type=hidden]")

    single = fragment(ui: :toggle_group, label: "View", name: "view", value: "flac", options: OPTIONS)
    assert_equal ["flac"], single.css("fieldset input[type=radio][name=view][checked]").map { |i| i["value"] }
    refute single.at_css("[data-bpu-roving]")
    many = fragment(ui: :toggle_group, label: "Stems", name: "stems[]", type: "multiple", values: %w[wav flac], options: OPTIONS)
    assert_equal 2, many.css("fieldset[data-bpu-roving] input[type=checkbox][name='stems[]'][checked]").length

    radios = fragment(ui: :radio_group, label: "Format", name: "format", value: "wav", required: true, error: "Pick one",
                      options: OPTIONS + [{value: "mp3", label: "MP3", hint: "Lossy", disabled: true}])
    assert_equal "Format*", radios.at_css("fieldset[aria-invalid=true] > legend").text
    assert_equal "Pick one", radios.at_css("##{radios.at_css('fieldset')['aria-describedby']}").text
    assert_equal ["wav"], radios.css("input[type=radio][name=format][required][checked]").map { |i| i["value"] }
    assert radios.at_css("input[value=mp3][disabled]")

    group = fragment(ui: :button_group, label: "Transport", children: [{ui: :button, label: "Play"}, {ui: :button, label: "Stop"}])
    assert_equal 2, group.css("[role=group][aria-label=Transport] > button.bpu-btn").length
  end

  def test_range_code_and_combobox_state
    slider = fragment(ui: :slider, label: "Gain", name: "gain", min: -60, max: 6, step: 0.5, value: -8.5, unit: "dB")
    range = slider.at_css("input[type=range][name=gain][min='-60'][max='6'][step='0.5'][value='-8.5']")
    assert_equal "-8.5 dB", range["aria-valuetext"]
    assert_equal "-8.5dB", slider.at_css("output[for='#{range['id']}']").text
    assert_equal "0", fragment(ui: :slider, label: "Send").at_css("input")["value"]

    otp = fragment(ui: :input_otp, label: "Code", name: "code", length: 6, group: 3, value: "12", autosubmit: true)
    code = otp.at_css("[data-bpu-otp=submit] input[name=code][autocomplete=one-time-code][inputmode=numeric][maxlength='6']")
    assert_equal "[0-9]{6}", code["pattern"]
    assert_equal ["1", "2", "", "", "", ""], otp.css(".bpu-otp-slot").map(&:text)
    assert_equal 1, otp.css(".bpu-otp-sep").length

    combo = fragment(ui: :combobox, label: "Engineer", name: "engineer", value: "leo", options: [
      {value: "maya", label: "Maya Okafor", group: "Studio"}, {value: "leo", label: "Leo Brandt", group: "Studio"},
      {value: "june", label: "June Park", disabled: true}
    ])
    assert_equal "leo", combo.at_css("input[type=hidden][name=engineer][data-bpu-default=leo]")["value"]
    text = combo.at_css("input[role=combobox][aria-expanded=false][aria-autocomplete=list]")
    assert_equal "Leo Brandt", text["value"]
    assert_nil text["name"]
    list = combo.at_css("[popover=manual] > ##{text['aria-controls']}[role=listbox]")
    assert_equal ["false", "true", "false"], list.css("[role=option]").map { |o| o["aria-selected"] }
    assert_equal "Studio", combo.at_css("##{list.at_css('[role=group]')['aria-labelledby']}").text
    assert list.at_css("[role=option][data-value=june][aria-disabled=true]")
    assert combo.at_css(".bpu-combobox-empty[hidden]")
  end
end
