# frozen_string_literal: true
require "minitest/autorun"
require "json"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../../lib/bauplan_ui"

class DisplayModuleTest < Minitest::Test
  NODES = %w[
    alert empty item kbd progress spinner skeleton separator typography
    code_block attachment marker bubble message message_scroller questionnaire trace
    description_list timeline
  ].freeze

  def catalog
    @catalog ||= JSON.parse(File.read(File.join(BauplanUI::ROOT, "catalog/display.json")))
  end

  def fragment(node = nil, scope: "test", **props)
    Nokogiri::HTML5.fragment(BauplanUI.render(node || props, scope: scope))
  end

  def test_all_nodes_registered_and_cataloged
    assert_equal NODES.sort, catalog.keys.sort
    NODES.each do |name|
      assert BauplanUI.registry.key?(name), "expected #{name} in BauplanUI.registry"
      entry = catalog.fetch(name)
      assert entry["description"].is_a?(String) && !entry["description"].strip.empty?, "#{name} missing description"
      assert entry["notes"].is_a?(String) && !entry["notes"].strip.empty?, "#{name} missing notes"
      assert_equal name, entry.dig("example", "ui"), "#{name} example ui mismatch"
    end
  end

  def test_catalog_examples_and_variants_roundtrip_and_closed_markup
    catalog.each do |name, entry|
      nodes = [["example", entry.fetch("example")]] + entry.fetch("variants", {}).to_a
      nodes.each do |label, node|
        roundtrip = JSON.parse(JSON.generate(node))
        doc = fragment(roundtrip, scope: "#{name}-#{label.downcase.gsub(/[^a-z0-9]+/, '-')}")
        assert_empty doc.css("[style]"), "#{name} (#{label}) emitted inline style"
        doc.css("[class]").each do |el|
          el["class"].split.each do |token|
            assert_match(/\Abpu-/, token, "#{name} (#{label}) non-namespaced class #{token}")
          end
        end
      end
    end
  end

  def test_alert_roles_and_dismissible
    warn_doc = fragment(ui: :alert, tone: "warning", title: "Peak warning")
    assert_equal "alert", warn_doc.at_css(".bpu-alert")["role"]

    info_doc = fragment(ui: :alert, tone: "positive", title: "Done", dismissible: true)
    assert_equal "status", info_doc.at_css(".bpu-alert")["role"]
    assert info_doc.at_css('button[data-bpu-dismiss="alert"]')
  end

  def test_item_link_and_no_nested_interactive
    link_only = fragment(ui: :item, title: "Golden Hour", href: "#preview", selected: true)
    assert_equal "a", link_only.at_css(".bpu-item").name
    assert_equal "true", link_only.at_css(".bpu-item")["aria-current"]

    with_trailing = fragment(ui: :item, title: "Studio B", href: "#preview",
      trailing: [{ui: :button, label: "Edit"}])
    assert_equal "div", with_trailing.at_css(".bpu-item").name
    assert with_trailing.at_css("a.bpu-item-link[href='#preview']")
    assert_empty with_trailing.css("a button, button a")

    disabled = fragment(ui: :item, title: "Locked", href: "#preview", disabled: true)
    assert_equal "div", disabled.at_css(".bpu-item").name
    assert_equal "true", disabled.at_css(".bpu-item")["aria-disabled"]
    assert_nil disabled.at_css("a")
  end

  def test_progress_determinate_and_indeterminate
    det = fragment(ui: :progress, label: "Export", value: 40, max: 80, show_value: true)
    bar = det.at_css("progress.bpu-progress-bar")
    assert_equal "40", bar["value"]
    assert_equal "80", bar["max"]
    assert_equal det.at_css("label")["for"], bar["id"]
    assert_equal "50%", det.at_css(".bpu-progress-val").text

    indet = fragment(ui: :progress, label: "Analyzing")
    assert_nil indet.at_css("progress.bpu-progress-bar")["value"]
    assert_equal "indeterminate", indet.at_css(".bpu-progress")["data-state"]

    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :progress, label: "Bad", value: -5) }
  end

  def test_separator_rules
    assert fragment(ui: :separator).at_css("hr.bpu-separator")
    vert = fragment(ui: :separator, orientation: "vertical")
    assert_equal "vertical", vert.at_css(".bpu-separator")["aria-orientation"]
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :separator, orientation: "vertical", label: "Nope") }
  end

  def test_typography_rules_and_xss_escaping
    q = fragment(ui: :typography, variant: "blockquote", text: "Keep <script>alert(1)</script> clean", cite: "Maya")
    assert_includes q.to_html, "&lt;script&gt;"
    refute_includes q.to_html, "<script>"
    assert_equal "— Maya", q.at_css("figcaption").text

    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :typography, variant: "ul", text: "wrong") }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :typography, variant: "h2", items: ["a"]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :typography, variant: "body", text: "ok", cite: "bad") }
  end

  def test_code_block_lines_and_highlight
    doc = fragment(ui: :code_block, filename: "check.sh", language: "bash",
      line_numbers: true, highlight_lines: [2], code: "echo one\necho two")
    assert_equal 2, doc.css(".bpu-code-line").size
    assert_equal "highlighted", doc.css(".bpu-code-line")[1]["data-state"]
    assert_equal "2", doc.css(".bpu-code-ln")[1].text
    assert_equal "echo two", doc.css("[data-bpu-code-line]")[1].text
  end

  def test_attachment_rules
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "bad.wav", status: "error") }
    err = fragment(ui: :attachment, name: "bad.wav", status: "error", error: "Corrupt header", href: "#preview")
    assert_nil err.at_css("a.bpu-attachment-name")
    assert_equal "alert", err.at_css(".bpu-attachment-error")["role"]
  end

  def test_questionnaire_validation_and_rails_form
    bad = {
      ui: :questionnaire, title: "Test",
      questions: [{id: "q1", prompt: "Pick", value: "missing", options: {a: "A"}}]
    }
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(bad) }

    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(BauplanUI::Helper)
    html = view.bauplan_ui_form(catalog.dig("questionnaire", "example"), url: "/briefs", method: :post, local: true)
    doc = Nokogiri::HTML5.fragment(html)
    assert doc.at_css('form[action="/briefs"] input[name="brief[target]"][value="planning"][checked]')
    assert doc.at_css('form[action="/briefs"] input[type="checkbox"][name="brief[deliverables][]"][value="plans"][checked]')
  end

  def test_trace_status_inference_and_native_details
    doc = fragment(ui: :trace, title: "Pipeline", steps: [
      {label: "Step 1", status: "done"},
      {label: "Step 2", status: "error", detail: "Clip detected", code: "peak: +0.3 dB"}
    ])
    assert_equal "error", doc.at_css(".bpu-trace")["data-state"]
    assert_equal 1, doc.css("details.bpu-trace-step").size
    assert_equal "peak: +0.3 dB", doc.at_css(".bpu-trace-code code").text
  end

  def test_item_unified_interactions_and_coexistence
    nav = fragment(ui: :item, id: "it-nav", title: "Release", href: "#preview", target: "_blank", frame: "detail")
    root = nav.at_css("a.bpu-item#it-nav")
    assert root
    assert_equal "#preview", root["href"]
    assert_equal "_blank", root["target"]
    assert_includes root["rel"].split, "noopener"
    assert_equal "detail", root["data-turbo-frame"]

    act = fragment(ui: :item, id: "it-act", title: "Cue bus", action: "monitor#switch")
    btn = act.at_css("button.bpu-item#it-act")
    assert_equal "button", btn["type"]
    assert_equal "click->monitor#switch", btn["data-action"]

    mut = fragment(ui: :item, title: "Archive", href: "/tracks/1/archive", method: "post", confirm: "Archive track?")
    mbtn = mut.at_css("button.bpu-item")
    assert_equal "post", mbtn["data-bpu-method"]
    assert_equal "/tracks/1/archive", mbtn["data-bpu-url"]
    assert_equal "Archive track?", mbtn["data-bpu-question"]
    assert_nil mut.at_css(".bpu-item-chevron")

    with_trailing = fragment(ui: :item, id: "it-row", title: "Studio B", action: "studio#open", selected: true,
      trailing: [{ui: :button, label: "Configure"}])
    assert_equal "div", with_trailing.at_css(".bpu-item#it-row").name
    assert_equal "", with_trailing.at_css(".bpu-item#it-row")["data-bpu-surface"]
    primary = with_trailing.at_css("button.bpu-item-link[data-bpu-primary]")
    assert_equal "click->studio#open", primary["data-action"]
    assert_equal "true", primary["aria-current"]
    assert_nil primary["id"], "id must not be duplicated on nested action"
    assert_equal 1, with_trailing.css("#it-row").size
    assert_empty with_trailing.css("a button, button a, button button, a a")

    with_interactive_leading = fragment(ui: :item, title: "Track", href: "#preview",
      leading: {ui: :artwork, src: "/art/studio.webp", alt: "Cover", href: "#preview"})
    assert_equal "div", with_interactive_leading.at_css(".bpu-item").name
    assert with_interactive_leading.at_css("a.bpu-item-link[data-bpu-primary]")
    assert with_interactive_leading.at_css("a.bpu-art")
    assert_empty with_interactive_leading.css("a a, a button, button a, button button")

    disabled_bound = fragment(ui: :item, id: "it-off", title: "Locked", href: "#preview", disabled: true)
    assert_equal "div", disabled_bound.at_css(".bpu-item#it-off").name
    assert_nil disabled_bound.at_css(".bpu-item#it-off")["data-bpu-surface"]
    assert_nil disabled_bound.at_css("a")
    off_btn = disabled_bound.at_css("button.bpu-item-link[disabled]")
    assert off_btn
    assert_nil off_btn["href"]
    assert_nil off_btn["data-action"]
    assert_nil off_btn["id"]

    disabled_mut = fragment(ui: :item, title: "Delete", href: "/tracks/1", method: "delete", disabled: true)
    off_mbtn = disabled_mut.at_css("button.bpu-item-link[disabled]")
    assert off_mbtn
    assert_nil off_mbtn["data-bpu-method"]

    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :item, title: "Both", href: "#a", action: "a#b") }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :item, title: "Bad method", method: "post") }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :item, title: "Unsafe mut", href: "https://example.com/x", method: "post") }
  end

  def test_attachment_unified_interactions_and_download_conflicts
    dl = fragment(ui: :attachment, id: "att-1", name: "master.wav", href: "#preview", download: true)
    assert_equal "", dl.at_css(".bpu-attachment#att-1")["data-bpu-surface"]
    assert dl.at_css("a.bpu-attachment-name[data-bpu-primary][href='#preview'][download]")
    assert dl.at_css("a.bpu-btn[href='#preview'][download]")
    assert_equal 1, dl.css("#att-1").size
    assert_equal 1, dl.css("[data-bpu-primary]").size

    act = fragment(ui: :attachment, name: "notes.pdf", action: "preview#open",
      actions: [{ui: :button, label: "Remove"}])
    assert_equal "", act.at_css(".bpu-attachment")["data-bpu-surface"]
    assert_equal "click->preview#open", act.at_css("button.bpu-attachment-name[data-bpu-primary]")["data-action"]
    assert_empty act.css("a button, button a, button button")

    mut = fragment(ui: :attachment, name: "old.wav", href: "/files/1", method: "delete", confirm: "Delete file?")
    mbtn = mut.at_css("button.bpu-attachment-name[data-bpu-primary]")
    assert_equal "delete", mbtn["data-bpu-method"]
    assert_equal "/files/1", mbtn["data-bpu-url"]
    assert_equal "Delete file?", mbtn["data-bpu-question"]

    off = fragment(ui: :attachment, name: "locked.wav", href: "#preview", download: true, disabled: true)
    assert_equal "true", off.at_css(".bpu-attachment")["aria-disabled"]
    assert_nil off.at_css(".bpu-attachment")["data-bpu-surface"]
    assert_nil off.at_css("a")
    assert off.at_css("button.bpu-attachment-name[disabled]")

    # Download conflicts
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "a.wav", download: true) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "a.wav", action: "f#dl", download: true) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "a.wav", href: "/f/1", method: "post", download: true) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "a.wav", href: "#preview", frame: "pane", download: true) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :attachment, name: "a.wav", href: "#preview", action: "f#open") }
  end

  def test_media_row_and_artwork_unified_interactions
    # media_row unbound preserves v1.0 button
    plain_row = fragment(ui: :media_row, src: "/art/pavilion.webp", label: "Afterimage", detail: "Nova Lane", meta: "3:28")
    assert_equal "button", plain_row.at_css(".bpu-media-row").name
    assert_equal "button", plain_row.at_css(".bpu-media-row")["type"]

    link_row = fragment(ui: :media_row, id: "mr-1", src: "/art/pavilion.webp", label: "Afterimage", href: "#preview", target: "_blank", frame: "player")
    a_row = link_row.at_css("a.bpu-media-row#mr-1")
    assert a_row
    assert_equal "#preview", a_row["href"]
    assert_equal "_blank", a_row["target"]
    assert_includes a_row["rel"].split, "noopener"
    assert_equal "player", a_row["data-turbo-frame"]

    act_row = fragment(ui: :media_row, src: "/art/pavilion.webp", label: "Afterimage", action: "player#select")
    assert_equal "click->player#select", act_row.at_css("button.bpu-media-row")["data-action"]

    mut_row = fragment(ui: :media_row, src: "/art/pavilion.webp", label: "Afterimage", href: "/queue/1", method: "post", confirm: "Queue?")
    m_row = mut_row.at_css("button.bpu-media-row")
    assert_equal "post", m_row["data-bpu-method"]
    assert_equal "/queue/1", m_row["data-bpu-url"]

    off_row = fragment(ui: :media_row, src: "/art/pavilion.webp", label: "Afterimage", href: "#preview", disabled: true)
    assert off_row.at_css("button.bpu-media-row[disabled]")
    assert_nil off_row.at_css("a")

    # artwork unbound preserves div (and empty alt is allowed when decorative/unbound)
    plain_art = fragment(ui: :artwork, src: "/art/studio.webp", alt: "")
    assert_equal "div", plain_art.at_css(".bpu-art").name

    link_art = fragment(ui: :artwork, id: "art-1", src: "/art/studio.webp", alt: "Golden Hour cover", href: "#preview")
    assert_equal "#preview", link_art.at_css("a.bpu-art#art-1")["href"]

    act_art = fragment(ui: :artwork, src: "/art/studio.webp", alt: "", label: "Play Golden Hour", action: "player#play")
    assert_equal "click->player#play", act_art.at_css("button.bpu-art")["data-action"]

    off_art = fragment(ui: :artwork, src: "/art/studio.webp", alt: "Golden Hour cover", href: "#preview", disabled: true)
    assert off_art.at_css("button.bpu-art[disabled]")
    assert_nil off_art.at_css("a")

    # Interactive artwork requires accessible name
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :artwork, src: "/art/studio.webp", alt: "", href: "#preview") }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :artwork, src: "/art/studio.webp", alt: "   ", action: "player#play") }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :artwork, src: "/art/studio.webp", alt: "Cover", href: "#a", action: "a#b") }

    # Interactive artwork inside interactive card has no nested interactive tags
    card_art = fragment(ui: :card, title: "Golden Hour", href: "#preview",
      media: {ui: :artwork, src: "/art/studio.webp", alt: "Open cover", action: "lightbox#open"},
      children: [{ui: :text, text: "3:44"}])
    assert_empty card_art.css("a button, button a, a a, button button")
    assert card_art.at_css("section[data-bpu-surface] a[data-bpu-primary]")
    assert card_art.at_css("button.bpu-art[data-action='click->lightbox#open']")
  end

  def test_description_list_semantics_slots_and_validation
    doc = fragment(ui: :description_list, variant: "panel", title: "Release",
      actions: [{ui: :link, label: "Edit", href: "#preview"}],
      items: [
        {term: "ISRC", value: "US-BPU-26-00412", actions: [{ui: :button, label: "Copy", size: "sm"}]},
        {term: "Engineer", content: {ui: :link, label: "Maya <script>x</script>", href: "#preview"}, detail: "Room B"}
      ])
    assert doc.at_css("section.bpu-panel.bpu-dl-section")
    assert doc.at_css("dl.bpu-dl")
    assert_equal 2, doc.css(".bpu-dl-item").size
    assert_equal "ISRC", doc.css("dt.bpu-dl-term")[0].text
    assert_equal "US-BPU-26-00412", doc.at_css(".bpu-dl-value").text
    assert doc.at_css("dd.bpu-dl-def a.bpu-link[href='#preview']")
    assert doc.at_css("dd.bpu-dl-def .bpu-dl-actions button")
    refute_includes doc.to_html, "<script>"

    grid = fragment(ui: :description_list, id: "dl-grid", layout: "grid", columns: "3",
      items: [{term: "Rate", value: "96 kHz", span: "full"}])
    assert_equal "dl", grid.at_css("#dl-grid").name
    assert_equal "grid", grid.at_css("dl.bpu-dl")["data-bpu-layout"]
    assert_equal "3", grid.at_css("dl.bpu-dl")["data-columns"]
    assert_equal "full", grid.at_css(".bpu-dl-item")["data-bpu-span"]

    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :description_list, items: [{term: "Empty"}]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :description_list, columns: "3", items: [{term: "A", value: "B"}]) }
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :description_list, layout: "rows", columns: "2", items: [{term: "A", value: "B"}]) }
  end

  def test_timeline_semantics_slots_and_escaping
    doc = fragment(ui: :timeline, variant: "panel", title: "History",
      actions: [{ui: :link, label: "All", href: "#preview"}],
      items: [
        {
          title: "Approved <img onerror=alert(1)>",
          timestamp: "14:20",
          meta: "Maya Lin",
          tone: "positive",
          icon: "circle-check",
          badge: {ui: :badge, label: "v4", tone: "positive"},
          description: "Passed loudness check.",
          content: [{ui: :attachment, name: "master.wav", href: "#preview", download: true}],
          actions: [{ui: :link, label: "Report", href: "#preview"}, {ui: :button, label: "Publish", size: "sm"}]
        },
        {title: "Opened", timestamp: "09:30"}
      ])
    assert doc.at_css("section.bpu-panel.bpu-timeline-section")
    assert doc.at_css("ol.bpu-timeline")
    assert_equal 2, doc.css("li.bpu-timeline-item").size
    assert_equal "positive", doc.css("li.bpu-timeline-item")[0]["data-tone"]
    assert_equal "14:20", doc.css("time.bpu-timeline-time")[0].text
    assert doc.at_css(".bpu-timeline-content .bpu-attachment")
    assert doc.at_css(".bpu-timeline-actions a.bpu-link[href='#preview']")
    assert doc.at_css(".bpu-timeline-actions button.bpu-btn")
    assert doc.at_css(".bpu-timeline-dot")
    refute_includes doc.to_html, "<img onerror"

    plain = fragment(ui: :timeline, id: "tl-sm", size: "sm", items: [{title: "Created"}])
    assert_equal "ol", plain.at_css("#tl-sm").name
    assert_equal "sm", plain.at_css("ol.bpu-timeline")["data-size"]
  end
end
