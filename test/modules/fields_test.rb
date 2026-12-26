# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../../lib/bauplan_ui"

class FieldsTest < Minitest::Test
  CATALOG = JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/fields.json")))
  NODES = %w[fieldset error_summary multi_select file_upload].freeze
  OPTIONS = [{value: "house", label: "House", group: "Electronic", hint: "Deep and tech"},
             {value: "techno", label: "Techno", group: "Electronic"},
             {value: "jazz", label: "Jazz"}, {value: "folk", label: "Folk", disabled: true}].freeze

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
      spec = BauplanUI.registry.fetch(name)
      props = spec[:required].merge(spec[:optional])
      assert_empty entry.fetch("defaults", {}).keys - props.keys.map(&:to_s), "#{name} documents a default for an unknown prop"
    end
  end

  def test_catalog_renders_closed_accessible_markup
    CATALOG.each do |name, entry|
      nodes = [entry.fetch("example"), *entry.fetch("variants").values]
      nodes.each do |node|
        html = BauplanUI.render(JSON.parse(JSON.generate(node)), scope: "demo")
        doc = Nokogiri::HTML5.fragment(html)
        assert doc.at_css("[class^=bpu-]"), "#{name} rendered nothing"
        assert_empty doc.css("[style]")
        refute_match(/https?:|<img/, html, "#{name} examples must not load external media")
        doc.css("[class]").each { |el| el["class"].split.each { |token| assert_match(/\Abpu-/, token) } }
        ids = doc.css("[id]").map { |el| el["id"] }
        assert_equal ids.uniq, ids, "#{name} repeats an id"
        %w[for aria-controls aria-describedby aria-labelledby popovertarget].each do |attr|
          doc.css("[#{attr}]").each do |el|
            el[attr].split.each { |id| assert_includes ids, id, "#{name} #{attr} points nowhere" }
          end
        end
        doc.css("input:not([type=hidden]),select,textarea").each do |control|
          named = doc.at_css("label[for='#{control['id']}']") || control.ancestors("label").first || control["aria-label"]
          assert named, "#{name} has an unnamed control"
        end
        doc.css("fieldset").each { |set| assert set.at_css("> legend"), "#{name} fieldset needs a legend" }
        doc.css("button").each { |button| assert_equal "button", button["type"] }
      end
      # Ids are stable and explicit ids are unique across a component page, where every example renders together.
      explicit = nodes.flat_map { |node| JSON.generate(node).scan(/"id":"([^"]+)"/).flatten }
      assert_equal explicit.uniq, explicit, "#{name} examples reuse an id"
    end
  end

  def test_untrusted_text_is_escaped
    html = BauplanUI.render(ui: :multi_select, label: "<b>Who</b>", name: "who[]", placeholder: "<i>pick</i>",
                         options: [{value: "a\"b", label: "<img src=x>", hint: "<u>x</u>", group: "<s>g</s>"}], values: ["a\"b"])
    refute_match(/<b>|<img src=x>|<u>|<s>|<i>/, html)
    html = BauplanUI.render(ui: :error_summary, title: "<b>Stop</b>", description: "<i>now</i>", errors: [{message: "<script>1</script>", field: "a\"onclick=\"x"}])
    refute_match(/<b>|<i>|<script>|"onclick=/, html)
    html = BauplanUI.render(ui: :file_upload, label: "<b>Stems</b>", prompt: "<i>go</i>", description: "<u>wav</u>")
    refute_match(/<b>|<i>|<u>/, html)
    html = BauplanUI.render(ui: :fieldset, label: "<b>Dates</b>", description: "<i>d</i>", children: [{ui: :text, text: "x"}])
    refute_match(/<b>|<i>/, html)
  end

  def test_typed_props_are_rejected_with_paths
    invalid("$.children", ui: :fieldset, label: "Dates", children: [])
    invalid("$.children[0]", ui: :fieldset, label: "Dates", children: [{ui: :settings, title: "No", groups: []}])
    invalid("$.variant", ui: :fieldset, label: "Dates", variant: "card", children: [{ui: :text, text: "x"}])
    invalid("$.errors", ui: :error_summary, title: "Stop", errors: [])
    invalid("$.errors[0].message", ui: :error_summary, title: "Stop", errors: [{field: "title"}])
    invalid("$.errors[0].field", ui: :error_summary, title: "Stop", errors: [{message: "Fix", field: "track title"}])
    invalid("$.errors[0].href", ui: :error_summary, title: "Stop", errors: [{message: "Fix", href: "/tracks"}])
    invalid("$.name", ui: :multi_select, label: "Genres", options: OPTIONS)
    invalid("$.options[0]", ui: :multi_select, label: "Genres", name: "g[]", options: [nil])
    invalid("$.options[0].colour", ui: :multi_select, label: "Genres", name: "g[]", options: [{value: "a", label: "A", colour: "red"}])
    invalid("$.variant", ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, variant: "dropdown")
    invalid("$.value", ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, value: "house")
    invalid("$.value", ui: :file_upload, label: "Stems", value: "a.wav")
    invalid("$.icon", ui: :file_upload, label: "Stems", icon: "paper-plane")
  end

  def test_cross_field_rules_are_checked_before_markup
    invalid("multi_select.name", ui: :multi_select, label: "Genres", name: "track[genre_ids]", options: OPTIONS)
    invalid("multi_select.options", ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS + [OPTIONS.first])
    invalid("multi_select.values", ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, values: ["ska"])
    invalid("multi_select.values", ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, values: %w[jazz jazz])
    invalid("file_upload.name", ui: :file_upload, label: "Stems", name: "session[stems]", multiple: true)
    error = assert_raises(BauplanUI::Invalid) do
      BauplanUI.validate(ui: :fieldset, label: "Files", children: [{ui: :file_upload, label: "Stems", name: "stems", multiple: true}])
    end
    assert_equal "$.children[0].name", error.path
  end

  def test_fieldset_groups_native_controls
    doc = fragment(ui: :fieldset, id: "window", label: "Release window", description: "Local time", hint: "Optional",
                   error: "Ends too early", required: true, disabled: true, variant: "outline", gap: "sm",
                   data: {controller: "range"}, children: [{ui: :input, label: "From", name: "from", type: "date"}])
    set = doc.at_css("fieldset#window.bpu-fieldset[disabled][data-variant=outline][aria-invalid=true][data-controller=range]")
    assert_equal "Release window*", set.at_css("> legend").text
    assert_equal ["Local time", "Optional", "Ends too early"], set["aria-describedby"].split.map { |id| doc.at_css("##{id}").text }
    assert set.at_css("> .bpu-fieldset-body[data-gap=sm] input[type=date][name=from]")
    plain = fragment(ui: :fieldset, label: "Options", hidden_label: true, children: [{ui: :checkbox, label: "Loop"}])
    assert plain.at_css("fieldset[data-variant=plain] > legend.bpu-sr")
    refute plain.at_css("fieldset")["aria-describedby"]
    nested = {ui: :settings, title: "Release", groups: [{ui: :fieldset, label: "Dates", children: [{ui: :fieldset, label: "Inner", children: [{ui: :text, text: "x"}]}]}]}
    assert_equal 2, Nokogiri::HTML5.fragment(BauplanUI.render(nested)).css("fieldset > legend").length
  end

  def test_error_summary_links_to_stable_field_ids
    form = {ui: :stack, children: [
      {ui: :error_summary, id: "problems", title: "2 problems", description: "Fix and resubmit", focus: true, errors: [
        {message: "Enter a title", field: "track_title"}, {message: "Pick a format", field: "track_format"},
        {message: "Choose genres", field: "track_genre_ids"}, {message: "Attach stems", field: "track_stems"},
        {message: "Check the dates", field: "track_window"}, {message: "Agree to the terms", field: "track_terms"},
        {message: "Someone else edited this track"}
      ]},
      {ui: :input, id: "track_title", label: "Title", name: "track[title]", error: "Enter a title"},
      {ui: :radio_group, id: "track_format", label: "Format", name: "track[format]", options: [{value: "wav", label: "WAV"}]},
      {ui: :multi_select, id: "track_genre_ids", label: "Genres", name: "track[genre_ids][]", options: OPTIONS},
      {ui: :file_upload, id: "track_stems", label: "Stems", name: "track[stems][]", multiple: true},
      {ui: :fieldset, id: "track_window", label: "Window", children: [{ui: :input, id: "track_from", label: "From", type: "date"}]},
      {ui: :checkbox, id: "track_terms", label: "I agree", name: "track[terms]"}
    ]}
    html = BauplanUI.render(form, scope: "page")
    assert_equal html, BauplanUI.render(form, scope: "elsewhere"), "explicit ids make the markup independent of scope"
    doc = Nokogiri::HTML5.fragment(html)
    summary = doc.at_css("#problems.bpu-error-summary[role=alert][tabindex='-1'][autofocus]")
    assert_equal "2 problems", doc.at_css("##{summary['aria-labelledby']}").text
    assert_equal "Fix and resubmit", summary.at_css("p").text
    links = summary.css("li > a")
    assert_equal 6, links.length
    targets = links.map { |link| doc.at_css(link["href"]) }
    assert_equal %w[input fieldset fieldset input fieldset input], targets.map(&:name)
    assert_equal %w[text file checkbox], targets.select { |el| el.name == "input" }.map { |el| el["type"] }
    assert_equal "Someone else edited this track", summary.css("li").last.inner_html
    assert_equal "Enter a title", doc.at_css("##{doc.at_css('#track_title')['aria-describedby']}").text
    refute fragment(ui: :error_summary, title: "Stop", errors: [{message: "Fix"}]).at_css("[autofocus]")
  end

  def test_multi_select_submits_real_checkboxes
    doc = fragment(ui: :multi_select, id: "genres", label: "Genres", name: "track[genre_ids][]", values: %w[house jazz],
                   options: OPTIONS, required: true, hint: "Up to three", error: "Too many", placeholder: "Choose", size: "sm")
    set = doc.at_css("fieldset#genres.bpu-multi-select[data-bpu-multi-select][data-variant=popover][data-size=sm][data-bpu-required][aria-invalid=true]")
    assert_nil set["name"]
    assert_equal "Genres*", set.at_css("> legend").text
    fields = set.css("input[name='track[genre_ids][]']")
    assert_equal %w[hidden checkbox checkbox checkbox checkbox], fields.map { |el| el["type"] }
    assert_equal ["", "house", "techno", "jazz", "folk"], fields.map { |el| el["value"] }
    assert_equal %w[house jazz], set.css("input[type=checkbox][checked]").map { |el| el["value"] }
    assert set.at_css("input[type=checkbox][value=folk][disabled]")
    set.css("input[type=checkbox]").each { |box| assert_equal "label", box.parent.name }
    assert_equal "HouseDeep and tech", set.at_css("input[value=house]").parent.text

    trigger = set.at_css("button.bpu-multi-select-trigger[type=button]")
    panel = set.at_css("##{trigger['popovertarget']}.bpu-multi-select-panel[popover=auto]")
    name = trigger["aria-labelledby"].split.map { |id| doc.at_css("##{id}").text }.join(" ")
    assert_equal "Genres* House, Jazz 2 selected", name
    shown = trigger.dup.tap { |copy| copy.css(".bpu-sr,[hidden]").each(&:remove) }.text.squeeze(" ").strip
    assert_equal "House, Jazz 2", shown
    assert_includes name, shown, "the visible text is part of the accessible name"
    assert_equal ["Up to three", "Too many"], trigger["aria-describedby"].split.map { |id| doc.at_css("##{id}").text }
    assert_equal trigger["aria-describedby"], set["aria-describedby"]
    assert_equal "2", trigger.at_css(".bpu-multi-select-count:not([hidden]):not([aria-hidden]) > [data-bpu-selected]").text
    search = panel.at_css("input[type=search][aria-label='Search Genres']")
    assert_nil search["name"], "the search text is never submitted"
    assert panel.at_css("##{search['aria-controls']}.bpu-multi-select-list")
    group = panel.at_css("[role=group]")
    assert_equal "Electronic", doc.at_css("##{group['aria-labelledby']}").text
    assert_equal %w[house techno], group.css("input").map { |el| el["value"] }
    assert_equal "2 selected", panel.at_css(".bpu-multi-select-foot > span").text
    assert_equal "Clear Genres", panel.at_css("button[data-bpu-clear]:not([disabled])").text
    assert panel.at_css(".bpu-multi-select-empty[role=status][hidden]")
  end

  def test_multi_select_variants_and_empty_state
    none = fragment(ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, placeholder: "Choose genres")
    assert_equal "Choose genres", none.at_css(".bpu-multi-select-value[data-bpu-empty][data-bpu-placeholder='Choose genres']").text
    assert none.at_css(".bpu-multi-select-count[hidden]")
    trigger = none.at_css(".bpu-multi-select-trigger")
    assert_equal "Genres Choose genres 0 selected", trigger["aria-labelledby"].split.map { |id| none.at_css("##{id}").text }.join(" ")
    assert none.at_css("button[data-bpu-clear][disabled]")
    assert_equal "Select…", fragment(ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS).at_css(".bpu-multi-select-value").text

    inline = fragment(ui: :multi_select, label: "Genres", name: "g[]", options: OPTIONS, variant: "inline", searchable: false,
                      include_hidden: false, disabled: true, hidden_label: true, values: ["folk"])
    set = inline.at_css("fieldset.bpu-multi-select[data-variant=inline][disabled]")
    assert set.at_css("> legend.bpu-sr")
    refute set.at_css("button.bpu-multi-select-trigger, [popover], input[type=search], input[type=hidden]")
    assert_equal 4, set.css(".bpu-multi-select-panel input[type=checkbox][name='g[]']").length
    assert set.at_css("button[data-bpu-clear][disabled]"), "a checked option that is disabled cannot be cleared"
  end

  def test_file_upload_is_one_native_input
    doc = fragment(ui: :file_upload, id: "stems", label: "Stems", name: "session[stems][]", multiple: true, accept: "audio/wav,.flac",
                   description: "WAV or FLAC", hint: "Up to 2 GB", error: "Too large", required: true,
                   data: {"direct-upload-url" => "/rails/active_storage/direct_uploads"})
    input = doc.at_css(".bpu-field [data-bpu-upload] .bpu-file-drop input#stems[type=file][name='session[stems][]'][multiple][required][aria-invalid=true]")
    assert_equal "audio/wav,.flac", input["accept"]
    assert_equal "/rails/active_storage/direct_uploads", input["data-direct-upload-url"]
    assert_equal 1, doc.css("input").length
    assert_equal "Stems*", doc.at_css("label[for=stems]").text
    assert_equal ["WAV or FLAC", "Up to 2 GB", "Too large"], input["aria-describedby"].split.map { |id| doc.at_css("##{id}").text }
    assert_equal "Choose files or drop them here", doc.at_css(".bpu-file-prompt[aria-hidden=true]").text
    assert_equal "", doc.at_css("ul.bpu-file-list[aria-label='Selected for Stems']").inner_html
    row = Nokogiri::HTML5.fragment(doc.at_css("[data-bpu-upload] > template").inner_html)
    assert row.at_css("li.bpu-file-item > .bpu-file-name + .bpu-file-size + button[type=button][data-bpu-file-remove][title=Remove]")

    single = fragment(ui: :file_upload, label: "Cover", name: "release[cover]", prompt: "Drop the artwork", icon: "image", disabled: true)
    assert_equal "Drop the artwork", single.at_css(".bpu-file-prompt").text
    assert single.at_css("input[type=file][name='release[cover]'][disabled]:not([multiple]):not([aria-describedby])")
    assert_equal "Choose a file or drop it here", fragment(ui: :file_upload, label: "Cover").at_css(".bpu-file-prompt").text
  end

  def test_rails_form_round_trip
    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    node = {ui: :fieldset, label: "Assets", children: [
      {ui: :multi_select, id: "release_genre_ids", label: "Genres", name: "release[genre_ids][]", values: ["jazz"], options: OPTIONS},
      {ui: :file_upload, id: "release_cover", label: "Cover", name: "release[cover]"},
      {ui: :button, label: "Save", type: "submit"}
    ]}
    doc = Nokogiri::HTML5.fragment(view.bauplan_ui_form(node, url: "/releases/7", method: :patch, local: true))
    form = doc.at_css("form[action='/releases/7'][enctype='multipart/form-data']")
    assert form, "a file input makes the Rails form multipart"
    sent = form.css("fieldset input[name='release[genre_ids][]']").select { |el| el["type"] == "hidden" || el.key?("checked") }
    assert_equal ["", "jazz"], sent.map { |el| el["value"] }
    assert form.at_css("input#release_cover[type=file][name='release[cover]']")
  end
end
