# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "active_model"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class InlineHintsTest < Minitest::Test
  OPTIONS = [{value: "b", label: "Level B"}].freeze
  HINT = ["Read ", {strong: "the notes"}, " and ", {label: ["sheet ", {em: "B2"}], href: "/sheets/b2"}, "."].freeze
  TARGETS = {
    field: {}, select: {options: {"b" => "Level B"}}, date_picker: {mode: "range"},
    checkbox: {}, switch: {}, input: {}, textarea: {}, native_select: {options: OPTIONS},
    input_group: {prefix: "m"}, input_otp: {}, slider: {}, combobox: {options: OPTIONS},
    radio_group: {name: "floor", options: OPTIONS}, multi_select: {name: "floors[]", options: OPTIONS},
    file_upload: {}, fieldset: {children: [{ui: :input, label: "Room"}]}, progress: {}
  }.freeze
  SINGLE_HELP = %i[field select date_picker].freeze

  def fragment(kind, **props)
    node = {ui: kind, label: "Plan", id: "plan", hint: HINT}.merge(TARGETS.fetch(kind), props)
    Nokogiri::HTML5.fragment(BauplanUI.render(node))
  end

  def test_inline_hints_are_associated_and_never_part_of_an_interactive_target
    TARGETS.each_key do |kind|
      assert_equal :inline, BauplanUI.contract(kind, compact: true)[:optional][:hint], kind
      doc = fragment(kind)
      id = SINGLE_HELP.include?(kind) ? "plan-help" : "plan-hint"
      hint = doc.at_css("##{id}")
      assert_equal "Read the notes and sheet B2.", hint.text, kind
      assert_equal "the notes", hint.at_css("strong").text, kind
      assert_equal "B2", hint.at_css("a[href='/sheets/b2'] em").text, kind
      assert_empty doc.css("label a, button a, a a, [role=option] a"), kind
      expected = %i[date_picker multi_select].include?(kind) ? 2 : 1
      assert_equal expected, doc.css("[aria-describedby='#{id}']").length, kind
    end
  end

  def test_single_help_fields_replace_the_hint_on_error
    SINGLE_HELP.each do |kind|
      doc = fragment(kind, error: "Review <b>dates</b>")
      assert_empty doc.css("a, b"), kind
      assert_equal "Review <b>dates</b>", doc.at_css("#plan-help[data-error]").text, kind
      assert_equal (kind == :date_picker ? 2 : 1), doc.css("[aria-invalid=true][aria-describedby='plan-help']").length, kind
    end
  end

  def test_description_hint_and_error_keep_their_reading_order
    %i[fieldset file_upload].each do |kind|
      doc = fragment(kind, description: "Details", error: "Invalid")
      assert_equal "plan-description plan-hint plan-error", doc.at_css("#plan")["aria-describedby"]
      assert_equal "Invalid", doc.at_css("#plan-error").text
      assert doc.at_css("#plan-hint a")
    end
  end

  def test_unlinked_emphasis_and_plain_choices_keep_the_compact_layout
    %i[checkbox switch].each do |kind|
      doc = fragment(kind, hint: ["Level ", {em: "B"}])
      assert_equal "B", doc.at_css("label small#plan-hint em").text
      plain = fragment(kind, hint: "Level B")
      assert_equal "Level B", plain.at_css("label small#plan-hint").text
      refute plain.at_css(".bpu-choice-field")
    end
  end

  class Review
    include ActiveModel::Model
    attr_accessor :approved
    validates :approved, acceptance: {accept: true, message: "confirm <first>"}
  end

  def test_bound_choices_keep_rails_names_escaped_errors_and_linked_hints_on_redisplay
    review = Review.new(approved: false)
    refute review.valid?
    builder = BauplanUI::FormBuilder.new(:review, review, ActionView::Base.with_empty_template_cache.empty, {})
    hint = [{strong: "<img>".html_safe}, " ", {label: [{em: "<script>".html_safe}], href: "/policy"}]
    %i[checkbox switch].each do |kind|
      doc = Nokogiri::HTML5.fragment(builder.public_send(kind, :approved, hint: hint))
      assert_equal %w[hidden checkbox], doc.css("input[name='review[approved]']").map { |input| input["type"] }
      assert_equal "review_approved-hint review_approved-error", doc.at_css("#review_approved[aria-invalid=true]")["aria-describedby"]
      assert_equal "Confirm <first>", doc.at_css("#review_approved-error").text
      assert_equal "<img>", doc.at_css("#review_approved-hint strong").text
      assert_equal "<script>", doc.at_css("#review_approved-hint a em").text
      assert_empty doc.css("img, script, first, label a")
    end
  end

  def test_options_names_labels_and_errors_still_require_plain_text
    %i[radio_group combobox multi_select].each do |kind|
      assert_raises(BauplanUI::Invalid) { fragment(kind, options: [OPTIONS.first.merge(hint: HINT)]) }
    end
    %i[name label error].each do |prop|
      assert_raises(BauplanUI::Invalid) { fragment(:input, prop => HINT) }
    end
  end
end
