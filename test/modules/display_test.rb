# frozen_string_literal: true
require "minitest/autorun"
require "json"
require "nokogiri"
require "action_view"
require "action_view/helpers"
require_relative "../../lib/timbre_ui"

class DisplayModuleTest < Minitest::Test
  NODES = %w[
    alert empty item kbd progress spinner skeleton separator typography
    code_block attachment marker bubble message message_scroller questionnaire trace
  ].freeze

  def catalog
    @catalog ||= JSON.parse(File.read(File.join(Timbre::ROOT, "catalog/display.json")))
  end

  def fragment(node = nil, scope: "test", **props)
    Nokogiri::HTML5.fragment(Timbre.render(node || props, scope: scope))
  end

  def test_all_nodes_registered_and_cataloged
    assert_equal NODES.sort, catalog.keys.sort
    NODES.each do |name|
      assert Timbre.registry.key?(name), "expected #{name} in Timbre.registry"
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
            assert_match(/\Atmb-/, token, "#{name} (#{label}) non-namespaced class #{token}")
          end
        end
      end
    end
  end

  def test_alert_roles_and_dismissible
    warn_doc = fragment(ui: :alert, tone: "warning", title: "Peak warning")
    assert_equal "alert", warn_doc.at_css(".tmb-alert")["role"]

    info_doc = fragment(ui: :alert, tone: "positive", title: "Done", dismissible: true)
    assert_equal "status", info_doc.at_css(".tmb-alert")["role"]
    assert info_doc.at_css('button[data-tmb-dismiss="alert"]')
  end

  def test_item_link_and_no_nested_interactive
    link_only = fragment(ui: :item, title: "Golden Hour", href: "#preview", selected: true)
    assert_equal "a", link_only.at_css(".tmb-item").name
    assert_equal "true", link_only.at_css(".tmb-item")["aria-current"]

    with_trailing = fragment(ui: :item, title: "Studio B", href: "#preview",
      trailing: [{ui: :button, label: "Edit"}])
    assert_equal "div", with_trailing.at_css(".tmb-item").name
    assert with_trailing.at_css("a.tmb-item-link[href='#preview']")
    assert_empty with_trailing.css("a button, button a")

    disabled = fragment(ui: :item, title: "Locked", href: "#preview", disabled: true)
    assert_equal "div", disabled.at_css(".tmb-item").name
    assert_equal "true", disabled.at_css(".tmb-item")["aria-disabled"]
    assert_nil disabled.at_css("a")
  end

  def test_progress_determinate_and_indeterminate
    det = fragment(ui: :progress, label: "Export", value: 40, max: 80, show_value: true)
    bar = det.at_css("progress.tmb-progress-bar")
    assert_equal "40", bar["value"]
    assert_equal "80", bar["max"]
    assert_equal det.at_css("label")["for"], bar["id"]
    assert_equal "50%", det.at_css(".tmb-progress-val").text

    indet = fragment(ui: :progress, label: "Analyzing")
    assert_nil indet.at_css("progress.tmb-progress-bar")["value"]
    assert_equal "indeterminate", indet.at_css(".tmb-progress")["data-state"]

    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :progress, label: "Bad", value: -5) }
  end

  def test_separator_rules
    assert fragment(ui: :separator).at_css("hr.tmb-separator")
    vert = fragment(ui: :separator, orientation: "vertical")
    assert_equal "vertical", vert.at_css(".tmb-separator")["aria-orientation"]
    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :separator, orientation: "vertical", label: "Nope") }
  end

  def test_typography_rules_and_xss_escaping
    q = fragment(ui: :typography, variant: "blockquote", text: "Keep <script>alert(1)</script> clean", cite: "Maya")
    assert_includes q.to_html, "&lt;script&gt;"
    refute_includes q.to_html, "<script>"
    assert_equal "— Maya", q.at_css("figcaption").text

    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :typography, variant: "ul", text: "wrong") }
    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :typography, variant: "h2", items: ["a"]) }
    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :typography, variant: "body", text: "ok", cite: "bad") }
  end

  def test_code_block_lines_and_highlight
    doc = fragment(ui: :code_block, filename: "check.sh", language: "bash",
      line_numbers: true, highlight_lines: [2], code: "echo one\necho two")
    assert_equal 2, doc.css(".tmb-code-line").size
    assert_equal "highlighted", doc.css(".tmb-code-line")[1]["data-state"]
    assert_equal "2", doc.css(".tmb-code-ln")[1].text
    assert_equal "echo two", doc.css("[data-tmb-code-line]")[1].text
  end

  def test_attachment_rules
    assert_raises(Timbre::Invalid) { Timbre.validate(ui: :attachment, name: "bad.wav", status: "error") }
    err = fragment(ui: :attachment, name: "bad.wav", status: "error", error: "Corrupt header", href: "#preview")
    assert_nil err.at_css("a.tmb-attachment-name")
    assert_equal "alert", err.at_css(".tmb-attachment-error")["role"]
  end

  def test_questionnaire_validation_and_rails_form
    bad = {
      ui: :questionnaire, title: "Test",
      questions: [{id: "q1", prompt: "Pick", value: "missing", options: {a: "A"}}]
    }
    assert_raises(Timbre::Invalid) { Timbre.render(bad) }

    view = ActionView::Base.with_empty_template_cache.empty
    view.extend(Timbre::Helper)
    html = view.timbre_form(catalog.dig("questionnaire", "example"), url: "/briefs", method: :post, local: true)
    doc = Nokogiri::HTML5.fragment(html)
    assert doc.at_css('form[action="/briefs"] input[name="brief[target]"][value="streaming"][checked]')
    assert doc.at_css('form[action="/briefs"] input[type="checkbox"][name="brief[deliverables][]"][value="wav24"][checked]')
  end

  def test_trace_status_inference_and_native_details
    doc = fragment(ui: :trace, title: "Pipeline", steps: [
      {label: "Step 1", status: "done"},
      {label: "Step 2", status: "error", detail: "Clip detected", code: "peak: +0.3 dB"}
    ])
    assert_equal "error", doc.at_css(".tmb-trace")["data-state"]
    assert_equal 1, doc.css("details.tmb-trace-step").size
    assert_equal "peak: +0.3 dB", doc.at_css(".tmb-trace-code code").text
  end
end
