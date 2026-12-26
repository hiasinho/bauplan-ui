# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"
require_relative "../lib/bauplan_ui/inline"

# The inline run helpers: validation, escaped rendering and translated templates.
class InlineTemplateTest < Minitest::Test
  SHEET = {label: "Sheet A-101", href: "/sheets/1"}.freeze

  class Sample < BauplanUI::View
    def initialize(value)
      super({})
      @value = value
    end

    def view_template = inline_text(@value)
  end

  def check(value) = BauplanUI.check_inline(value, "$.text")
  def html(value) = Sample.new(value).call

  def rejects(path, message = nil)
    error = assert_raises(BauplanUI::Invalid) { yield }
    assert_equal path, error.path, error.message
    assert_match message, error.detail if message
  end

  def test_plain_string_keeps_the_text_rule
    assert_equal "  Plan  ", check("  Plan  ")
    [" \n", "", nil, 3, SHEET].each { |value| rejects("$.text") { check(value) } }
  end

  def test_runs_are_normalized_and_keep_their_spacing
    runs = [" See ", {"label" => "Sheet A-101", "href" => "/sheets/1"}, " ", {"strong" => "now"}, {em: "please"}, ""]
    assert_equal [" See ", SHEET, " ", {strong: "now"}, {em: "please"}, ""], check(runs)
    assert_equal check(runs), check(check(runs))
    assert runs[1].key?("label"), "the authored value is not mutated"
  end

  def test_rejects_lists_without_readable_text
    rejects("$.text", /nonempty/) { check([]) }
    rejects("$.text", /whitespace/) { check([" ", "\n", ""]) }
  end

  def test_rejects_malformed_runs_at_their_own_path
    rejects("$.text[1]", /flat list/) { check(["a", ["b"]]) }
    [nil, 4, true, :strong].each { |run| rejects("$.text[0]", /string or/) { check([run]) } }
    rejects("$.text[0]", /record/) { check([{}]) }
    rejects("$.text[0]", /names/) { check([{1 => "a"}]) }
    rejects("$.text[0].strong", /duplicate/) { check([{:strong => "a", "strong" => "b"}]) }
    rejects("$.text[0].href", /duplicate/) { check([{:label => "a", :href => "/a", "href" => "/b"}]) }
    rejects("$.text[0].html", /unexpected/) { check([{html: "<b>a</b>"}]) }
    rejects("$.text[0].em", /unexpected/) { check([{strong: "a", em: "b"}]) }
    rejects("$.text[0].class", /unexpected/) { check([SHEET.merge(class: "x")]) }
    rejects("$.text[0].strong", /unexpected/) { check([SHEET.merge(strong: "x")]) }
    rejects("$.text[0].strong") { check([{strong: " "}]) }
    rejects("$.text[0].em") { check([{em: ["nested"]}]) }
    rejects("$.text[0].label") { check([{href: "/a"}]) }
    rejects("$.text[0].href") { check([{label: "a"}]) }
  end

  def test_links_use_the_existing_href_rule
    ["javascript:alert(1)", "//evil.test", "http://insecure.test", "/a b", "data:text/html,x", "sheets/1", ""].each do |href|
      rejects("$.text[0].href") { check([{label: "a", href: href}]) }
    end
    ["/sheets/1", "?page=2", "#plan", "https://example.test/a", "mailto:a@example.test", "tel:+431234"].each do |href|
      assert_equal href, check([{label: "a", href: href}]).first[:href]
    end
  end

  def test_renders_only_escaped_text_strong_em_and_links
    runs = check(["<i>x</i> &amp; ", {strong: "<b>"}, " ", {em: "a&b"}, {label: "<script>", href: "/a?x=1&amp;y=\"2"}, "."])
    fragment = Nokogiri::HTML5.fragment(html(runs))
    assert_equal %w[strong em a], fragment.css("*").map(&:name)
    assert_equal "<i>x</i> &amp; <b> a&b<script>.", fragment.text
    assert_equal({"class" => "bpu-link bpu-inline-link", "href" => "/a?x=1&amp;y=\"2"}, fragment.at("a").attributes.transform_values(&:value))
    assert_equal "&lt;b&gt; &amp;amp;", html("<b> &amp;")
  end

  def test_detects_embedded_links
    assert BauplanUI.inline_link?(["a", SHEET])
    assert BauplanUI.inline_link?([{"label" => "a", "href" => "/a"}])
    refute BauplanUI.inline_link?("/sheets/1")
    refute BauplanUI.inline_link?(["href", {strong: "a"}])
    refute BauplanUI.inline_link?(nil)
  end

  def test_translated_link_label_is_one_escaped_link_per_placeholder
    label = BauplanUI.inline("%{sheet} (%{revision})", sheet: {strong: "A <12>"}, revision: {em: "%{sheet}"})
    runs = BauplanUI.inline("%{ref} / %{ref}", ref: SHEET.merge(label: label))
    anchor = '<a class="bpu-link bpu-inline-link" href="/sheets/1"><strong>A &lt;12&gt;</strong> (<em>%{sheet}</em>)</a>'
    assert_equal "#{anchor} / #{anchor}", html(runs)
    assert_equal runs, check(JSON.parse(JSON.generate(runs)))
    rejects("$.ref.label[1].label") { BauplanUI.inline("%{ref}", ref: SHEET.merge(label: ["See ", SHEET])) }
    rejects("$.ref.label") { BauplanUI.inline("%{ref}", ref: SHEET.merge(label: [" ", ""])) }
  end

  def test_label_diagnostics_collect_multiple_nested_paths
    issues = BauplanUI.diagnose(ui: :text, text: [{label: [{strong: nil}, {em: ""}], href: "bad"}])
    assert_equal %w[$.text[0].label[0].strong $.text[0].label[1].em $.text[0].href], issues.map { |i| i[:path] }
  end

  def test_template_follows_the_translated_word_order
    parts = {name: "Ada", sheet: SHEET}
    assert_equal ["Ada reviewed ", SHEET, "."], BauplanUI.inline("%{name} reviewed %{sheet}.", **parts)
    assert_equal [SHEET, " wurde von Ada geprüft."], BauplanUI.inline("%{sheet} wurde von %{name} geprüft.", **parts)
  end

  def test_template_preserves_spacing_punctuation_and_repeats
    bold = {strong: "A"}
    assert_equal ["  (", bold, ", ", bold, ")!  "], BauplanUI.inline("  (%{room}, %{room})!  ", room: bold)
    assert_equal [bold, {em: "b"}], BauplanUI.inline("%{a}%{b}", a: bold, b: {"em" => "b"})
    assert_equal ["Hall B"], BauplanUI.inline("Hall %{room}", room: "B")
  end

  def test_template_percent_signs
    assert_equal ["100% of 50 % — %"], BauplanUI.inline("100%% of %{n} % — %", n: "50")
    assert_equal ["%{name} is Ada, %Ada"], BauplanUI.inline("%%{name} is %{name}, %%%{name}", name: "Ada")
    assert_equal ["5% %s"], BauplanUI.inline("%{n}%% %s", n: "5")
  end

  def test_template_substitutes_in_one_pass_and_never_as_markup
    runs = BauplanUI.inline("%{a} %{b}", a: "%{b} %%", b: "<b>")
    assert_equal ["%{b} %% <b>"], runs
    assert_equal "%{b} %% &lt;b&gt;", html(runs)

    safe = Class.new(String) { def html_safe? = true }
    assert_equal "&lt;i&gt; &lt;b&gt;", html(BauplanUI.inline(safe.new("<i> %{a}"), a: safe.new("<b>")))
  end

  def test_template_rejects_missing_and_extra_parts
    rejects("$.template", /%\{name\}/) { BauplanUI.inline("Hi %{name}") }
    rejects("$.template", /%\{ name \}/) { BauplanUI.inline("Hi %{ name }", name: "Ada") }
    rejects("$.room", /no %\{room\}/) { BauplanUI.inline("Hi %{name}", name: "Ada", room: "B") }
    rejects("$.name", /no %\{name\}/) { BauplanUI.inline("Hi %%{name}", name: "Ada") }
    rejects("$.name") { BauplanUI.inline("Hi %{name", name: "Ada") }
  end

  def test_template_accepts_only_a_string_or_one_record_per_part
    [["a"], [SHEET], nil, 3, :ada].each do |part|
      rejects("$.name") { BauplanUI.inline("Hi %{name}", name: part) }
    end
    rejects("$.name.href") { BauplanUI.inline("Hi %{name}", name: {label: "a", href: "javascript:x"}) }
    rejects("$.name.html") { BauplanUI.inline("Hi %{name}", name: {html: "x"}) }
    rejects("$.template", /string/) { BauplanUI.inline(nil) }
    rejects("$.template", /nonempty/) { BauplanUI.inline("") }
    rejects("$.template", /whitespace/) { BauplanUI.inline(" %{a} ", a: "") }
  end
end
