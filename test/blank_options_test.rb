# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "active_model"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

# "" as a real select choice: rendering, the prompt and required rules, and Rails redisplay.
class BlankOptionsTest < Minitest::Test
  class Filing
    include ActiveModel::Model
    include ActiveModel::Attributes
    attribute :title, :string
    attribute :priority, :integer
    attribute :visibility, :string
    attribute :billable, :boolean
    validates :title, presence: true
    def self.model_name = ActiveModel::Name.new(self, nil, "Filing")
  end

  PRIORITIES = [["No priority", ""], ["Low", 1], ["High", 2]].freeze
  SCOPES = [{value: "team", label: "Team"}, {value: "", label: "Inherit from project"}].freeze

  def view = @view ||= ActionView::Base.with_empty_template_cache.empty

  def builder(record)
    BauplanUI::FormBuilder.new(:filing, record, view, {})
  end

  def select(**props)
    html = BauplanUI.render({ui: :native_select, label: "Scope", id: "scope", name: "scope", options: SCOPES}.merge(props))
    Nokogiri::HTML5.fragment(html)
  end

  def bound(record, attribute, **props)
    Nokogiri::HTML5.fragment(builder(record).select(attribute, **props)).at_css("select")
  end

  def marked(node) = node.css("option[selected]").map { |option| option["value"] }

  def rejected(path, **props)
    error = assert_raises(BauplanUI::Invalid) { select(**props) }
    assert_equal path, error.path, error.message
    error.message
  end

  def test_blank_value_selects_the_blank_option
    doc = select(value: "")
    assert_equal ["team", ""], doc.css("option").map { |option| option["value"] }, "value=\"\" must be emitted, not dropped"
    assert_equal [""], marked(doc)
    assert_equal "Inherit from project", doc.at_css("option[selected]").text
    assert_empty marked(select), "omitted value marks nothing"
    assert_equal ["team"], marked(select(value: "team"))
    assert_equal [""], marked(select(value: "", options: SCOPES.map { |o| o.merge(group: "Access") }))
  end

  def test_labels_stay_nonblank_values_stay_strings_and_unique
    rejected("$.options[0].label", options: [{value: "", label: "  "}])
    rejected("$.options[0].value", options: [{value: nil, label: "None"}])
    assert_includes rejected("$.options", options: [{value: "", label: "None"}, {value: "", label: "Any"}]), "unique"
    assert_includes rejected("$.value", value: "", options: [{value: "team", label: "Team"}]), "unexpected"
    assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :input, label: " ", name: "x") }
  end

  def test_placeholder_is_the_prompt_and_excludes_a_blank_option
    plain = [{value: "team", label: "Team"}]
    [{}, {value: ""}].each do |value|
      doc = select(options: plain, placeholder: "Choose", **value)
      assert_equal [""], marked(doc), value.inspect
      assert_equal "Choose", doc.at_css("option[selected]").text
    end
    assert_equal ["team"], marked(select(options: plain, placeholder: "Choose", value: "team"))
    assert select(options: [], placeholder: "Choose", value: "").at_css("select[disabled]")
    assert_includes rejected("$.placeholder", placeholder: "Choose"), "keep one"
  end

  def test_required_only_allows_a_blank_option_the_browser_treats_as_missing
    first = [{value: "", label: "None"}, {value: "team", label: "Team"}]
    assert select(options: first, required: true, value: "").at_css("select[required]")
    rejected("$.required", required: true)
    rejected("$.required", required: true, options: first.map { |o| o.merge(group: "Access") })
    assert select(required: false)
  end

  def test_simple_select_takes_a_blank_choice_key
    doc = Nokogiri::HTML5.fragment(BauplanUI.render(ui: :select, label: "Scope", name: "scope", value: "",
                                                    options: {"team" => "Team", "" => "Inherit"}))
    assert_equal [""], marked(doc)
  end

  def test_bound_values_redisplay_after_an_invalid_post
    # What the browser posts when the blank choice is kept and the title is left empty.
    record = Filing.new("title" => "", "priority" => "", "visibility" => "", "billable" => "")
    refute record.valid?
    assert_nil record.priority, "Rails casts the posted blank"
    assert_equal "", record.visibility
    billable = [["Yes", true], ["No", false], ["Undecided", ""]]
    {priority: PRIORITIES, visibility: SCOPES, billable: billable}.each do |attribute, options|
      assert_equal [""], marked(bound(record, attribute, options: options)), attribute.to_s
    end
    assert_equal ["2"], marked(bound(Filing.new(priority: "2"), :priority, options: PRIORITIES))
    assert_equal ["false"], marked(bound(Filing.new(billable: "0"), :billable, options: billable))
    assert_equal ["team"], marked(bound(record, :visibility, options: SCOPES, value: "team")), "explicit value wins"
    assert_equal [""], marked(bound(Filing.new, :priority, options: {"" => "None", "1" => "Low"}))
  end

  def test_bound_blank_without_a_blank_option_is_unchanged
    record = Filing.new(visibility: "")
    assert_empty marked(bound(record, :priority, options: [["Low", 1]]))
    assert_empty marked(bound(record, :visibility, options: %w[team]))
    assert_equal [""], marked(bound(record, :visibility, options: %w[team], placeholder: "Choose"))
    assert_empty marked(bound(nil, :priority, options: PRIORITIES)), "without a record nothing is known"
    stale = bound(Filing.new(visibility: "old"), :visibility, options: SCOPES)
    assert_equal ["old"], marked(stale), "a saved value outside the list still survives"
  end

  def test_rails_prompt_options_are_not_silently_accepted
    %i[include_blank prompt].each do |prop|
      assert_raises(BauplanUI::Invalid) { bound(Filing.new, :priority, options: PRIORITIES, prop => "Any") }
    end
  end
end
