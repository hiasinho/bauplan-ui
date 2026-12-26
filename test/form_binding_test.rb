# frozen_string_literal: true
require "minitest/autorun"
require "nokogiri"
require "active_record"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

class FormBindingTest < Minitest::Test
  # Own connection and model names, so the suite can share one process with other Rails fixtures.
  class Record < ActiveRecord::Base
    self.abstract_class = true
    establish_connection(adapter: "sqlite3", database: ":memory:")
    def self.model_name = ActiveModel::Name.new(self, nil, name.demodulize)
  end

  Record.connection.instance_eval do
    create_table(:labels) { |t| t.string :name }
    create_table(:genres) { |t| t.string :title }
    create_table(:album_genres) { |t| t.integer :album_id; t.integer :genre_id }
    create_table(:songs) { |t| t.integer :album_id; t.string :title }
    create_table :albums do |t|
      t.string :name
      t.text :notes
      t.boolean :public
      t.integer :status
      t.integer :label_id
      t.integer :plays
      t.decimal :price, precision: 8, scale: 2
      t.date :released_on
      t.date :withdrawn_on
      t.datetime :announced_at
      t.string :pin
    end
  end

  class Label < Record; end

  class Genre < Record
    def display = "#{title} ♪"
  end

  class AlbumGenre < Record
    belongs_to :album, class_name: "FormBindingTest::Album"
    belongs_to :genre, class_name: "FormBindingTest::Genre"
  end

  class Song < Record
    validates :title, presence: true
  end

  class Album < Record
    belongs_to :label, class_name: "FormBindingTest::Label", optional: false
    has_many :album_genres, class_name: "FormBindingTest::AlbumGenre"
    has_many :genres, through: :album_genres, class_name: "FormBindingTest::Genre"
    has_many :songs, class_name: "FormBindingTest::Song"
    accepts_nested_attributes_for :songs
    enum :status, draft: 0, mastered: 1
    attr_accessor :password, :cover, :booklets
    validates :name, presence: true, length: {minimum: 3}
    validates :notes, presence: true, on: :update
    validates :plays, presence: true, if: :public
    validates :genres, presence: true
    validates :pin, presence: true, allow_blank: true
    def summary = "#{name} by #{label&.name}"
    def wipe(*) = raise("dispatched") # takes arguments, so it is not a reader
  end

  Search = Struct.new(:genre_ids, :public)

  I18n.backend.store_translations(:en,
    helpers: {label: {album: {name: "Album title", songs: {title: "Track title"}}},
              hint: {album: {name: "As printed on the sleeve.", label: "The imprint releasing it."}}},
    activerecord: {attributes: {album: {notes: "Liner notes", statuses: {mastered: "Final master"}}}})

  def setup
    [AlbumGenre, Song, Album, Genre, Label].each(&:delete_all)
    @view = ActionView::Base.with_empty_template_cache.empty
    @label = Label.create!(name: "Blue Note")
    @jazz, @folk = %w[Jazz Folk].map { |title| Genre.create!(title: title) }
    @album = Album.create!(name: "Meridian", label: @label, genres: [@jazz], status: :draft, public: true, plays: 7, notes: "Studio mix")
  end

  def builder(record = @album, name = :album, **options)
    ActionView::Helpers::FormBuilder.new(name, record, @view, options)
  end

  def resolve(ui, attribute, record: @album, path: "$", **props)
    BauplanUI::FormBinding.new(builder(record)).resolve(props.merge(ui: ui, attribute: attribute), path)
  end

  def invalid(path, &block)
    error = assert_raises(BauplanUI::Invalid, &block)
    assert_equal path, error.path, error.message
    error
  end

  def test_resolves_an_ordinary_node
    node = resolve(:input, "name", "placeholder" => "Untitled")
    assert_equal({ui: "input", placeholder: "Untitled", label: "Album title", id: "album_name",
      hint: "As printed on the sleeve.", required: true, name: "album[name]", value: "Meridian"}, node)
    assert BauplanUI.validate(node)
    assert_equal "Plays", resolve(:field, :plays)[:label]
    assert_equal "Liner notes", resolve(:textarea, :notes)[:label]
    assert_equal "main_album_name", BauplanUI::FormBinding.new(builder(namespace: :main)).resolve({ui: :input, attribute: :name})[:id]
    scoped = BauplanUI::FormBinding.new(builder(nil, :search)).resolve({ui: :input, attribute: :query})
    assert_equal({ui: "input", label: "Query", id: "search_query", name: "search[query]"}, scoped)
  end

  def test_explicit_props_win_except_name
    node = resolve(:input, :name, label: "Title", id: "custom", value: "Draft", hint: "Short", required: false)
    assert_equal ["Title", "custom", "Draft", "Short", false, "album[name]"], node.values_at(:label, :id, :value, :hint, :required, :name)
    invalid("$.form.name") { resolve(:input, :name, name: "other", path: "$.form") }
    invalid("$.ui") { resolve(:button, :name) }
    invalid("$.attribute") { resolve(:input, nil) }
  end

  def test_text_values_redisplay_what_was_typed
    @album.assign_attributes(plays: "12abc", price: "12.50", released_on: "2026-03-01", password: "secret", pin: "12ab")
    @album.announced_at = Time.utc(2026, 3, 1, 9, 30)
    assert_equal "12abc", resolve(:input, :plays, type: :number)[:value]
    assert_equal "12.50", resolve(:input_group, :price, prefix: "$")[:value]
    assert_equal "12.5", resolve(:input, :price, record: Album.new(price: BigDecimal("12.5")).tap(&:clear_changes_information))[:value]
    assert_equal "2026-03-01", resolve(:input, :released_on, type: :date)[:value]
    assert_equal "2026-03", resolve(:input, :released_on, type: "month", record: Album.new(released_on: Date.new(2026, 3, 1)))[:value]
    assert_equal "2026-03-01T09:30", resolve(:input, :announced_at, type: "datetime-local")[:value]
    refute resolve(:input, :password, type: :password).key?(:value)
    refute resolve(:input_group, :password, type: "password", reveal: true).key?(:value)
    refute resolve(:input_otp, :pin).key?(:value)
    assert_equal "12ab", resolve(:input_otp, :pin, mode: :alphanumeric)[:value]
    refute resolve(:textarea, :notes, record: Album.new).key?(:value)
    refute resolve(:input, :label).key?(:value), "an association reader is not text"
  end

  def test_only_attributes_and_application_readers_are_dispatched
    %w[destroy delete reload save touch wipe object_id attributes errors freeze to_param].each do |name|
      invalid("$.attribute") { resolve(:input, name) }
    end
    ["name]x", "name=", "destroy!", "Name", ""].each { |name| invalid("$.attribute") { resolve(:input, name) } }
    assert Album.exists?(@album.id)
    refute @album.frozen?
    assert_includes invalid("$.attribute") { resolve(:input, :nmae) }.message, "Try name"
    assert_equal "Meridian by Blue Note", resolve(:input, :summary)[:value]
    genres = Genre.all
    invalid("$.label_method") { resolve(:multi_select, :genre_ids, options: genres, label_method: :destroy) }
    invalid("$.value_method") { resolve(:multi_select, :genre_ids, options: genres, value_method: "delete") }
    assert_equal 2, Genre.count
  end

  def test_errors_and_hints_follow_associations
    @album.assign_attributes(name: "", label: nil, genre_ids: [])
    refute @album.valid?
    assert_equal "Can't be blank and is too short (minimum is 3 characters)", resolve(:input, :name)[:error]
    owner = resolve(:select, :label_id, options: Label.all)
    assert_equal ["Label", "Must exist", "The imprint releasing it."], owner.values_at(:label, :error, :hint)
    genres = resolve(:multi_select, :genre_ids, options: Genre.all)
    assert_equal ["Genres", "Can't be blank"], genres.values_at(:label, :error)
    @album.errors.add(:public, "must be accepted")
    assert_equal "Must be accepted", resolve(:switch, :public)[:error]
    assert BauplanUI.validate(owner) && BauplanUI.validate(genres)
  end

  def test_summary_maps_association_errors_to_controls
    @album.errors.add(:label, "must exist")
    @album.errors.add(:genres, "can't be blank")
    html = BauplanUI::FormContext.new(builder).render({ui: :error_summary})
    links = Nokogiri::HTML5.fragment(html).css("a").map { |a| a["href"] }
    assert_equal %w[#album_label_id #album_genre_ids], links
  end

  def test_required_needs_an_unconditional_presence_validation
    fresh = Album.new
    assert resolve(:input, :name)[:required]
    assert resolve(:select, :label_id, options: Label.all)[:required]
    assert resolve(:multi_select, :genre_ids, options: Genre.all)[:required]
    assert resolve(:textarea, :notes)[:required], "on: :update applies to a saved record"
    refute resolve(:textarea, :notes, record: fresh).key?(:required)
    refute resolve(:input, :plays).key?(:required), "conditional"
    refute resolve(:input, :pin).key?(:required), "allow_blank"
    refute resolve(:switch, :public).key?(:required)
    refute resolve(:switch, :public, record: Search.new).key?(:required)
  end

  def test_toggles_follow_rails_checkbox_rules
    assert_equal({ui: "switch", label: "Public", id: "album_public", name: "album[public]", checked: true}, resolve(:switch, :public))
    refute resolve(:checkbox, :public, record: Album.new)[:checked]
    refute resolve(:checkbox, :public, record: Album.new(public: false))[:checked]
    assert resolve(:checkbox, :status, value: "draft", unchecked: "mastered")[:checked]
    assert resolve(:checkbox, :plays, record: Album.new(plays: 1))[:checked]
    refute resolve(:checkbox, :public, checked: false)[:checked]
    on, off = [@jazz, @folk].map { |genre| resolve(:checkbox, :genre_ids, value: genre.id.to_s, label: genre.title) }
    assert_equal ["album[genre_ids][]", "album_genre_ids_#{@jazz.id}", true], on.values_at(:name, :id, :checked)
    assert_equal ["album[genre_ids][]", "album_genre_ids_#{@folk.id}", false], off.values_at(:name, :id, :checked)
    refute on.key?(:required), "required on each box would demand every member"
  end

  def test_choices_accept_lists_pairs_maps_and_records
    status = resolve(:select, :status, options: Album.statuses.keys)
    assert_equal "native_select", status[:ui]
    assert_equal [{value: "draft", label: "Draft"}, {value: "mastered", label: "Final master"}], status[:options]
    assert_equal "draft", status[:value]
    assert_equal status[:options], resolve(:radio_group, :status)[:options], "an enum supplies its own options"
    pairs = resolve(:native_select, :status, options: [["Rough", "draft"], ["Done", :mastered, {disabled: true}]])
    assert_equal [{value: "draft", label: "Rough"}, {value: "mastered", label: "Done", disabled: true}], pairs[:options]
    map = resolve(:select, :status, options: {"draft" => "Rough", mastered: "Done"})
    assert_equal [{value: "draft", label: "Rough"}, {value: "mastered", label: "Done"}], map[:options]
    records = resolve(:combobox, :label_id, options: Label.all)
    assert_equal [[{value: @label.id.to_s, label: "Blue Note"}], @label.id.to_s], records.values_at(:options, :value)
    custom = resolve(:multi_select, :genre_ids, options: Genre.order(:id), label_method: :display, value_method: ->(genre) { "g#{genre.id}" })
    assert_equal [{value: "g#{@jazz.id}", label: "Jazz ♪"}, {value: "g#{@folk.id}", label: "Folk ♪"}], custom[:options].first(2)
    passthrough = resolve(:combobox, :label_id, options: [{"value" => @label.id, "label" => "Blue Note", "hint" => "NYC"}])
    assert_equal [{value: @label.id.to_s, label: "Blue Note", hint: "NYC"}], passthrough[:options]
    invalid("$.options") { resolve(:select, :label_id) }
    invalid("$.label_method") { resolve(:select, :label_id, options: [AlbumGenre.new(id: 1)]) }
    [status, pairs, map, records, passthrough].each { |node| assert BauplanUI.validate(node) }
  end

  def test_stale_choices_and_array_values_survive
    retired = Label.create!(name: "Riverside")
    @album.update!(label: retired, genres: [@jazz, @folk])
    owner = resolve(:select, :label_id, options: [@label])
    assert_equal [@label, retired].map { |label| label.id.to_s }, owner[:options].map { |option| option[:value] }
    assert_equal "Blue Note", owner[:options].first[:label]
    refute_includes owner[:options].last[:label], "Riverside", "names outside the offered scope stay private"
    assert_equal retired.id.to_s, owner[:value]
    genres = resolve(:multi_select, :genre_ids, options: [@jazz])
    assert_equal [@jazz, @folk].map { |genre| genre.id.to_s }, genres[:values]
    assert_equal [@jazz, @folk].map { |genre| genre.id.to_s }, genres[:options].map { |option| option[:value] }
    assert_equal "album[genre_ids][]", genres[:name]
    @album.status = "mastered"
    assert_equal({value: "mastered", label: "Final master"}, resolve(:radio_group, :status, options: %w[draft])[:options].last)
    empty = resolve(:multi_select, :genre_ids, options: Genre.none, record: Album.new)
    assert_equal [[], false], [empty[:options], empty.key?(:values)]
    typed = resolve(:multi_select, :genre_ids, record: Search.new(["", 3, "3", "old"]), options: [["Jazz", 3]])
    assert_equal [%w[3 old], %w[3 old]], [typed[:values], typed[:options].map { |option| option[:value] }]
    refute resolve(:select, :label_id, options: Label.all, record: Album.new).key?(:value)
    [owner, genres, empty, typed].each { |node| assert BauplanUI.validate(node) }
  end

  def test_nested_builders_keep_rails_indices
    @album.songs.create!(title: "Prelude")
    @album.songs.build.valid?
    nodes = []
    builder.fields_for(:songs) do |child|
      nodes << BauplanUI::FormBinding.new(child).resolve({ui: :input, attribute: :title})
      ""
    end
    assert_equal %w[album[songs_attributes][0][title] album[songs_attributes][1][title]], nodes.map { |node| node[:name] }
    assert_equal %w[album_songs_attributes_0_title album_songs_attributes_1_title], nodes.map { |node| node[:id] }
    assert_equal ["Track title"], nodes.map { |node| node[:label] }.uniq
    assert_equal ["Prelude", nil], nodes.map { |node| node[:value] }
    assert_equal [nil, "Can't be blank"], nodes.map { |node| node[:error] }
  end

  def test_date_picker_binds_single_dates_and_ranges
    @album.update!(released_on: Date.new(2026, 3, 1), withdrawn_on: Date.new(2026, 4, 2), announced_at: Time.utc(2026, 2, 3, 23))
    assert_equal ["album[released_on]", "2026-03-01"], resolve(:date_picker, :released_on).values_at(:name, :value)
    assert_equal "2026-02-03", resolve(:date_picker, :announced_at)[:value]
    range = resolve(:date_picker, :released_on, attribute_end: :withdrawn_on, mode: :range)
    assert_equal ["album[withdrawn_on]", "2026-04-02"], range.values_at(:name_end, :value_end)
    refute resolve(:date_picker, :released_on, record: Album.new(released_on: "soon")).key?(:value)
    assert BauplanUI.validate(range)
    invalid("$.attribute_end") { resolve(:date_picker, :released_on, attribute_end: "destroy!") }
  end

  def test_file_controls_ask_uploads_before_naming
    original = BauplanUI::FormUploads.method(:resolve)
    seen = nil
    BauplanUI::FormUploads.define_singleton_method(:resolve) do |form, attribute, props, path|
      seen = [form.object, attribute, props.dup, path]
      props.merge(multiple: true, required: false)
    end
    @album.errors.add(:booklets, "is too large")
    node = resolve(:file_upload, :booklets, accept: "application/pdf", path: "$.files", required: true)
    assert_equal [@album, :booklets, "$.files"], seen.values_at(0, 1, 3)
    assert_equal({ui: "file_upload", accept: "application/pdf", required: true, label: "Booklets", id: "album_booklets", error: "Is too large"}, seen[2])
    assert_equal ["album[booklets][]", true, false], node.values_at(:name, :multiple, :required)
    assert BauplanUI.validate(node)
  ensure
    BauplanUI::FormUploads.define_singleton_method(:resolve, original)
  end

  def test_plain_file_input_has_no_value
    assert_equal({ui: "input", type: :file, label: "Cover", id: "album_cover", name: "album[cover]"}, resolve(:input, :cover, type: :file))
  end

  def test_requested_form_renders_through_the_shared_context
    @album.assign_attributes(name: "", notes: "<b>Mix</b>")
    @album.valid?
    tree = {ui: :stack, children: [
      {ui: :input, attribute: :name, maxlength: 8}, {ui: :textarea, attribute: :notes}, {ui: :switch, attribute: :public},
      {ui: :select, attribute: :status, options: Album.statuses.keys},
      {ui: :multi_select, attribute: :genre_ids, options: Genre.all}, {ui: :file_upload, attribute: :cover}
    ]}
    doc = Nokogiri::HTML5.fragment(BauplanUI::FormContext.new(builder).render(tree.transform_keys(&:to_s)))
    name = doc.at_css('input#album_name[name="album[name]"][required][aria-invalid=true]')
    assert_equal "Album title*", doc.at_css("label[for=album_name]").text
    assert_includes doc.at_css("##{name["aria-describedby"].split.last}").text, "Can't be blank"
    assert_equal "<b>Mix</b>", doc.at_css('textarea[name="album[notes]"]').text
    assert doc.at_css('input[role=switch][name="album[public]"][checked]')
    assert_equal "Draft", doc.at_css('select[name="album[status]"] option[selected][value=draft]').text
    assert_equal [@jazz.id.to_s], doc.css('input[name="album[genre_ids][]"][checked]').map { |box| box["value"] }
    assert doc.at_css('input[type=file][name="album[cover]"]')
    ids = doc.css("[id]").map { |element| element["id"] }
    assert_equal ids.uniq, ids
  end
end
