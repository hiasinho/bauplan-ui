# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "active_record"
require "active_model"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

# A bound choice whose saved or submitted value is outside the options the application offered.
class StaleChoiceTest < Minitest::Test
  class Record < ActiveRecord::Base
    self.abstract_class = true
    establish_connection(adapter: "sqlite3", database: ":memory:")
    def self.model_name = ActiveModel::Name.new(self, nil, name.demodulize)
  end

  Record.connection.instance_eval do
    create_table(:keepers, id: :string) { |t| t.string :name }
    create_table(:badges) { |t| t.string :name }
    create_table(:badge_vaults) { |t| t.integer :badge_id; t.integer :vault_id }
    create_table(:vaults) { |t| t.string :title; t.string :keeper_id; t.string :city; t.integer :status }
  end

  class Keeper < Record; end
  class Badge < Record; end

  class BadgeVault < Record
    belongs_to :badge, class_name: "StaleChoiceTest::Badge"
    belongs_to :vault, class_name: "StaleChoiceTest::Vault"
  end

  class Vault < Record
    belongs_to :keeper, class_name: "StaleChoiceTest::Keeper", optional: false
    has_many :badge_vaults, class_name: "StaleChoiceTest::BadgeVault"
    has_many :badges, through: :badge_vaults, class_name: "StaleChoiceTest::Badge"
    enum :status, open: 0, sealed: 1
  end

  # No associations: the attribute name, the value and the offered options are all there is.
  Transfer = Struct.new(:owner_id, :tag_ids, :reviewer, :reference)

  FALLBACK = BauplanUI::ENGLISH.dig(:native_select, :unavailable)
  OFFERED = "0b0e7f4a-1111-4aaa-8bbb-000000000001"
  HIDDEN = "deadbeef-2222-4ccc-9ddd-000000000002"
  UNKNOWN = "facade00-3333-4eee-8fff-000000000003"

  def setup
    [BadgeVault, Vault, Badge, Keeper].each(&:delete_all)
    @ann = Keeper.create!(id: OFFERED, name: "Ann Offered")
    @zed = Keeper.create!(id: HIDDEN, name: "Zed Hidden")
    @view = ActionView::Base.with_empty_template_cache.empty
  end

  def render(ui, attribute, record, name: :vault, **props)
    html = BauplanUI::FormBuilder.new(name, record, @view, {}).bauplan_ui(props.merge(ui: ui, attribute: attribute))
    Nokogiri::HTML5.fragment(html)
  end

  def chosen(doc) = doc.css("option[selected]").map { |option| [option["value"], option.text, option.key?("disabled")] }

  def queries
    seen = []
    log = ->(*, payload) { seen << payload[:sql] unless payload[:name] == "SCHEMA" }
    ActiveSupport::Notifications.subscribed(log, "sql.active_record") { yield }
    seen
  end

  def test_foreign_key_shows_readable_text_and_keeps_the_value
    vault = Vault.create!(title: "North", keeper: @zed)
    vault = Vault.find(vault.id)
    offered = Keeper.where(id: OFFERED).load
    doc = nil
    assert_empty queries { doc = render(:native_select, :keeper_id, vault, options: offered) }, "must not look the record up"
    assert_equal [[HIDDEN, FALLBACK, false]], chosen(doc)
    assert_equal ["Ann Offered", FALLBACK], doc.css("option").map(&:text)
    refute_includes doc.text, "Zed"
    refute_match(/deadbeef/i, doc.text)
  end

  def test_missing_and_unauthorized_records_look_the_same
    texts = [HIDDEN, UNKNOWN, "GBP", "7"].map do |id|
      doc = render(:native_select, :keeper_id, Vault.new(keeper_id: id), options: [@ann])
      assert_equal id, doc.at_css("option[selected]")["value"]
      doc.text
    end
    assert_equal 1, texts.uniq.length, "the text must not reveal whether a record exists"
  end

  def test_submitted_value_survives_with_its_error
    vault = Vault.new("keeper_id" => UNKNOWN)
    refute vault.valid?
    doc = render(:native_select, :keeper_id, vault, options: [@ann])
    assert_equal [[UNKNOWN, FALLBACK, false]], chosen(doc)
    assert_equal "true", doc.at_css("select")["aria-invalid"]
    assert_equal "Must exist", doc.at_css("[data-error]").text
  end

  def test_empty_authorized_scope
    doc = render(:native_select, :keeper_id, Vault.new(keeper_id: HIDDEN), options: Keeper.none)
    assert_equal [[HIDDEN, FALLBACK, false]], chosen(doc)
    refute doc.at_css("select").key?("disabled"), "the saved value still submits"
  end

  def test_offered_options_keep_their_own_label
    vault = Vault.new(keeper_id: HIDDEN)
    doc = render(:native_select, :keeper_id, vault, options: [["Former keeper", HIDDEN], ["Ann", OFFERED]], unavailable_label: "Gone")
    assert_equal [[HIDDEN, "Former keeper", false]], chosen(doc)
    refute_includes doc.text, "Gone"
    assert_empty chosen(render(:native_select, :keeper_id, Vault.new, options: [@ann], unavailable_label: "Gone"))
  end

  def test_every_choice_control_hides_the_key
    vault = Vault.new(keeper_id: HIDDEN)
    radio = render(:radio_group, :keeper_id, vault, options: [@ann])
    assert_equal HIDDEN, radio.at_css("input[checked]")["value"]
    combo = render(:combobox, :keeper_id, vault, options: [@ann])
    assert_equal [HIDDEN, FALLBACK], [combo.at_css("input[type=hidden]")["value"], combo.at_css("[role=combobox]")["value"]]
    [radio, combo].each do |doc|
      assert_includes doc.text, FALLBACK
      refute_includes doc.text, HIDDEN
    end
  end

  def test_several_unavailable_members_have_distinct_names
    offered, *hidden = %w[Fragile Signed Loaned].map { |name| Badge.create!(name: name) }
    vault = Vault.create!(title: "North", keeper: @ann, badges: [offered, *hidden])
    boxes = lambda do |**props|
      render(:multi_select, :badge_ids, vault, options: [offered], **props).css("input[type=checkbox]").map do |box|
        [box["value"], box.key?("checked"), box.ancestors("label").first.text.strip]
      end
    end
    ids = hidden.map { |badge| badge.id.to_s }
    assert_equal [[offered.id.to_s, true, "Fragile"], [ids[0], true, "#{FALLBACK} (1)"], [ids[1], true, "#{FALLBACK} (2)"]], boxes.call
    assert_equal ["Fragile", "Retired badge (1)", "Retired badge (2)"], boxes.call(unavailable_label: "Retired badge").map(&:last)
    vault.badges.delete(hidden.last)
    assert_equal ["Fragile", FALLBACK], boxes.call.map(&:last)
  end

  def test_members_held_as_records_hide_their_keys
    badge = Badge.create!(name: "Loaned")
    vault = Vault.create!(title: "North", keeper: @ann, badges: [badge])
    transfer = Transfer.new(nil, nil, [badge])
    [[], Badge.none, [["Fragile", 0]]].each do |options|
      {badges: vault, reviewer: transfer}.each do |attribute, record|
        doc = render(:multi_select, attribute, record, options: options)
        box = doc.css("input[type=checkbox][checked]")
        assert_equal [badge.id.to_s], box.map { |node| node["value"] }
        assert_equal FALLBACK, box.first.ancestors("label").first.text.strip, [attribute, options].inspect
        refute_includes doc.text, "Loaned"
      end
    end
    words = render(:multi_select, :reviewer, Transfer.new(nil, nil, %w[jazz]), options: [])
    assert_equal "jazz", words.at_css("input[checked]").ancestors("label").first.text.strip
  end

  def test_meaningful_values_are_not_replaced
    city = render(:native_select, :city, Vault.new(city: "Old harbour"), options: %w[Lisbon Porto])
    assert_equal [["Old harbour", "Old harbour", false]], chosen(city)
    I18n.backend.store_translations(:en, activerecord: {attributes: {vault: {statuses: {sealed: "Sealed for good"}}}})
    status = render(:native_select, :status, Vault.new(status: "sealed"), options: %w[open])
    assert_equal [["sealed", "Sealed for good", false]], chosen(status)
    unit = render(:native_select, :reference, Transfer.new(nil, nil, nil, "GBP"), options: [["Euro", "EUR"]])
    assert_equal [["GBP", "GBP", false]], chosen(unit)
  end

  def test_keys_are_recognized_without_an_association
    transfer = Transfer.new(17, [3, 4], 18)
    assert_equal [["17", FALLBACK, false]], chosen(render(:select, :owner_id, transfer, options: [["Ann", 1]]))
    assert_equal [["18", FALLBACK, false]], chosen(render(:select, :reviewer, transfer, options: [@ann]))
    assert_equal [["18", FALLBACK, false]], chosen(render(:select, :reviewer, transfer, options: Keeper.none))
    once = Enumerator.new { |list| (@runs = @runs.to_i + 1) && list << ["Nobody", ""] << @ann }
    [Set[@ann], [["Nobody", ""], @ann], [{value: "", label: "Nobody"}, @ann], once].each do |options|
      [{}, {value_method: :id}, {value_method: "id"}, {value_method: ->(keeper) { keeper.id }}].each do |props|
        doc = nil
        assert_empty queries { doc = render(:select, :reviewer, transfer, options: options, **props) }
        assert_equal [["18", FALLBACK, false]], chosen(doc), [options.class, props].inspect
      end
    end
    assert_equal 4, @runs, "one enumeration per render"
    assert_equal [["18", "18", false]], chosen(render(:select, :reviewer, transfer, options: [["Fifteen", 15]]))
    opaque = Transfer.new("hTqZkWbN")
    assert_equal [["hTqZkWbN", FALLBACK, false]], chosen(render(:select, :owner_id, opaque, options: [["Ann", 1]]))
    assert_includes render(:multi_select, :tag_ids, transfer, options: [["Loud", 3]]).text, FALLBACK
  end

  def test_unavailable_label_names_any_missing_value
    label = "Archived keeper <&>"
    vault = Vault.new(keeper_id: HIDDEN, city: "Old harbour", status: "sealed")
    assert_equal [[HIDDEN, label, false]], chosen(render(:select, :keeper_id, vault, options: [@ann], unavailable_label: label))
    assert_equal [["Old harbour", label, false]], chosen(render(:select, :city, vault, options: %w[Porto], unavailable_label: label))
    assert_equal [["sealed", label, false]], chosen(render(:select, :status, vault, options: %w[open], unavailable_label: label))
  end

  def test_unavailable_label_belongs_to_bound_choices_only
    vault = Vault.new(title: "North", keeper_id: HIDDEN)
    path = ->(&block) { assert_raises(BauplanUI::Invalid, &block).path }
    assert_equal "$.unavailable_label", path.call { render(:select, :keeper_id, vault, options: [@ann], unavailable_label: " ") }
    assert_equal "$.unavailable_label", path.call { render(:select, :keeper_id, vault, options: [@ann], unavailable_label: nil) }
    controls = BauplanUI::FormBinding::UNAVAILABLE_LABEL_CONTROLS
    assert_equal %w[select native_select combobox radio_group multi_select], controls
    assert_equal controls, BauplanUI::FORM_CONTRACT.dig(:options, :unavailable_label, :controls)
    %i[input textarea hidden_field checkbox].each do |ui|
      assert_equal "$.unavailable_label", path.call { render(ui, :title, vault, unavailable_label: "Gone") }, ui.to_s
    end
    standalone = {ui: :native_select, label: "Keeper", options: [{value: "a", label: "Ann"}]}
    assert_equal "$.unavailable_label", path.call { BauplanUI.validate(standalone.merge(unavailable_label: "Gone")) }
  end

  def test_standalone_and_explicit_values_stay_strict
    standalone = {ui: :native_select, label: "Keeper", options: [{value: "a", label: "Ann"}], value: HIDDEN}
    assert_raises(BauplanUI::Invalid) { BauplanUI.render(standalone) }
    assert_raises(BauplanUI::Invalid) { render(:select, :keeper_id, Vault.new, options: [@ann], value: HIDDEN) }
  end

  def test_fallback_follows_the_locale
    enforced = I18n.enforce_available_locales
    I18n.enforce_available_locales = false
    I18n.backend.store_translations(:"de-AT", bauplan_ui: {native_select: {unavailable: "Nicht verfügbar"}})
    vault = Vault.new(keeper_id: HIDDEN)
    draw = -> { chosen(render(:select, :keeper_id, vault, options: [@ann])).first[1] }
    assert_equal ["Nicht verfügbar", FALLBACK], [I18n.with_locale(:"de-AT", &draw), draw.call]
  ensure
    I18n.enforce_available_locales = enforced
  end
end
