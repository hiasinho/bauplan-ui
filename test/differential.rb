# frozen_string_literal: true

# Differential properties for the Rails binding. For a generated record, the form a browser would
# submit must be the same whether the controls come from Rails' own helpers (the oracle),
# BauplanUI::FormBuilder or a declarative tree given to bauplan_ui_form. Control IDs must agree too, so
# labels, system tests and error links written against Rails keep working.
#
#   ruby test/differential.rb                  100 cases per property, engine-chosen seed
#   CASES=1000 SEED=246 ruby test/differential.rb
#   ONLY=nested ruby test/differential.rb      properties whose name contains "nested"
#   BLOB=... ONLY=flat ruby test/differential.rb   replay one failure from the blob in its report
#   ARTIFACTS=dir                              where a failing case's HTML goes (build/differential)
require "json"
require "fileutils"
require "hegel"
require "nokogiri"
require "active_record"
require "action_view"
require "action_view/helpers"
require_relative "../lib/bauplan_ui"

# What a generated Rails application configures. A bare ActionView would omit IDs from form_with.
ActionView::Helpers::FormHelper.form_with_generates_ids = true
ActionView::Helpers::FormHelper.form_with_generates_remote_forms = false

ActiveRecord::Base.establish_connection(adapter: "sqlite3", database: ":memory:")
ActiveRecord::Migration.verbose = false
ActiveRecord::Schema.define do
  create_table :studio_projects do |t|
    t.string :name
    t.text :description
    t.integer :plays
    t.boolean :public
    t.string :tier
    t.string :status
    t.string :stage
    t.text :moods
  end
  create_table(:studio_tags) { |t| t.string :name }
  create_table(:studio_projects_tags, id: false) { |t| t.integer :project_id; t.integer :tag_id }
  create_table :studio_tracks do |t|
    t.references :project
    t.string :title
    t.text :notes
  end
end

# A namespaced model, so the param key and every ID carry the namespace: studio_project[name].
module Studio
  def self.table_name_prefix = "studio_"

  class Tag < ActiveRecord::Base; end

  class Track < ActiveRecord::Base
    belongs_to :project, optional: true
  end

  class Project < ActiveRecord::Base
    has_and_belongs_to_many :tags, join_table: "studio_projects_tags"
    has_many :tracks, -> { order(:id) }, inverse_of: :project
    accepts_nested_attributes_for :tracks, allow_destroy: true
    serialize :moods, type: Array, coder: JSON
  end
end

module Differential
  extend Hegel::Syntax::Methods

  class Mismatch < StandardError; end

  TAGS = ["Jazz", "R&B", "<Rock>"].map { |name| Studio::Tag.create!(name: name) }.freeze
  # Boundaries of HTML text: the newline a parser drops after <textarea>, markup, entities that must
  # not be decoded twice, the end tag itself, quotes for attribute values and multibyte characters.
  BITS = ["a", "Z", "0", " ", "\n", "\r\n", "\t", "<b>", "&", "&amp;", "&#10;", "\"", "'", "</textarea>", "<!--",
          "🎹", "界", "é", "\u00a0"].freeze
  CHOICES = ["draft", "live", "archived", "Live", "a&b", "<x>", "two words", "0"].freeze
  MOODS = ["jazz", "lofi", "late_night", "mid-tempo", "3"].freeze
  PLAYS = ["abc", "1e3", " 7 ", "", "007", "1.5"].freeze
  TIERS = [nil, "", "pro", "free", "PRO", "pro "].freeze
  FLAT = %i[name plays description public tier status stage tag_ids moods].freeze
  VIEW = ActionView::Base.with_empty_template_cache

  module_function

  EDGES = ["", " ", "\n", "\n\n", "\r\n", "\nline", "line\n", "&amp;", "&lt;b&gt;", "</textarea>"].freeze
  def words = one_of(just(nil), sampled_from(EDGES), arrays(sampled_from(BITS), max_size: 10).map(&:join), text(max_size: 12))
  def subset(values, min_size: 0) = arrays(sampled_from(values), unique: true, min_size: min_size, max_size: values.length)
  def choice = one_of(just(nil), just(""), sampled_from(CHOICES))

  # ---- generated cases ---------------------------------------------------------------------------

  def form_options(tc)
    namespace = tc.draw(sampled_from([nil, "main", "admin_v2"]))
    scope = tc.draw(sampled_from([nil, "clip", "admin[project]"]))
    {namespace: namespace, scope: scope}
  end

  def flat_case(tc)
    attributes = {
      name: tc.draw(words), description: tc.draw(words),
      plays: tc.draw(one_of(just(nil), integers(min_value: -3, max_value: 1000), sampled_from(PLAYS))),
      public: tc.draw(sampled_from([nil, true, false])), tier: tc.draw(sampled_from(TIERS)),
      status: tc.draw(choice), stage: tc.draw(choice),
      tag_ids: tc.draw(subset(TAGS.map(&:id))), moods: tc.draw(subset(MOODS))
    }
    kinds = tc.draw(subset(FLAT, min_size: 1))
    record = Studio::Project.new(attributes)
    record.save!(validate: false) if tc.draw(booleans)
    controls = kinds.map do |attr|
      case attr
      when :name then {kind: :text, attr: attr}
      when :plays then {kind: :number, attr: attr}
      when :description then {kind: :textarea, attr: attr}
      when :public then {kind: :toggle, attr: attr, ui: tc.draw(sampled_from(%w[checkbox switch])), on: "1", off: "0"}
      when :tier then {kind: :toggle, attr: attr, ui: "checkbox", on: "pro", off: "free"}
      when :status, :stage
        offered = tc.draw(subset(CHOICES, min_size: 1))
        labelled = tc.draw(booleans)
        {kind: attr == :status ? :select : :radio, attr: attr, ui: tc.draw(sampled_from(%w[select native_select])),
         options: offered.map { |value| [labelled ? "#{value.upcase} & co" : value, value] },
         current: attributes[attr]}
      when :tag_ids then {kind: :collection, attr: attr}
      when :moods then {kind: :members, attr: attr, values: tc.draw(subset(MOODS, min_size: 1))}
      end
    end
    [record, controls, attributes]
  end

  def nested_case(tc)
    name = tc.draw(words)
    rows = tc.draw(arrays(tuples(words, words, booleans), max_size: 3))
    saved = tc.draw(integers(min_value: 0, max_value: rows.length))
    record = Studio::Project.new(name: name)
    build = proc do |title, notes, marked|
      track = record.tracks.build(title: title, notes: notes)
      track.mark_for_destruction if marked
    end
    rows.first(saved).each(&build)
    record.save!(validate: false) if saved.positive? || tc.draw(booleans)
    rows.drop(saved).each(&build)
    inner = [{kind: :text, attr: :title}, {kind: :textarea, attr: :notes}, {kind: :toggle, attr: :_destroy, ui: "checkbox", on: "1", off: "0"}]
    controls = [{kind: :text, attr: :name}, {kind: :nested, attr: :tracks, children: inner}]
    [record, controls, {name: name, tracks: rows.map { |title, notes, marked| {title: title, notes: notes, destroy: marked} }, saved: saved}]
  end

  # A select offering an explicit "" choice, a radio group, and fields that depend on either by equals.
  def choice_case(tc)
    attributes = {
      name: tc.draw(words), stage: tc.draw(choice), status: tc.draw(choice),
      plays: tc.draw(sampled_from([nil, 0, 1, 7])), public: tc.draw(sampled_from([nil, true, false]))
    }
    record = Studio::Project.new(attributes)
    record.save!(validate: false) if tc.draw(booleans)
    attr = tc.draw(sampled_from(%i[status plays public]))
    values = case attr
             when :status then tc.draw(subset(CHOICES, min_size: 1))
             when :plays then tc.draw(subset(%w[0 1 2], min_size: 1))
             else tc.draw(subset(%w[true false], min_size: 1))
             end
    options = values.map { |value| [value.upcase, value] }
    options.insert(tc.draw(integers(min_value: 0, max_value: options.length)), ["Any", ""])
    select = {kind: :blank_select, attr: attr, ui: tc.draw(sampled_from(%w[select native_select])),
              options: options, current: record.public_send(attr).to_s}
    offered = tc.draw(subset(CHOICES, min_size: 1))
    radio = {kind: :radio, attr: :stage, options: offered.map { |value| [value, value] }, current: attributes[:stage]}
    source = tc.draw(booleans) ? radio : select
    conditional = {kind: :conditional, source: source, equals: tc.draw(sampled_from(source[:options].map(&:last))),
                   child: {kind: :text, attr: :name}}
    controls = [select, radio]
    controls.insert(tc.draw(booleans) ? controls.length : 0, conditional)
    [record, controls, attributes]
  end

  # ---- three renderings of one control list ------------------------------------------------------

  # BauplanUI keeps a saved value that is no longer offered selectable. Rails given the same list is the oracle.
  def offered(control)
    current = control[:current]
    stale = current.nil? || current.strip.empty? || control[:options].any? { |_, value| value == current }
    stale ? control[:options] : control[:options] + [[current, current]]
  end

  def native(view, f, control)
    attr = control[:attr]
    case control[:kind]
    # A nil or "" value redisplays as the "" option wherever it sits. Rails needs to be told.
    when :blank_select then f.select(attr, offered(control), selected: control[:current])
    when :conditional
      control[:source_id] = f.field_id(control[:source][:attr])
      control[:source_name] = f.field_name(control[:source][:attr])
      view.content_tag(:fieldset, native(view, f, control[:child]))
    when :text then f.text_field(attr)
    when :number then f.number_field(attr)
    when :textarea then f.text_area(attr)
    when :toggle then f.check_box(attr, {}, control[:on], control[:off])
    when :select then f.select(attr, offered(control))
    when :radio
      control[:group_id] = f.field_id(attr)
      view.safe_join(offered(control).map { |_, value| f.radio_button(attr, value) })
    when :collection
      control[:group_id] = f.field_id(attr)
      f.collection_check_boxes(attr, TAGS, :id, :name)
    when :members then view.safe_join(control[:values].map { |value| f.check_box(attr, {multiple: true}, value, nil) })
    when :nested then f.fields_for(attr) { |child| view.safe_join(control[:children].map { |c| native(view, child, c) }) }
    end
  end

  # The BauplanUI nodes for a control. Trees must survive JSON, so they name tags by pairs instead of records.
  def nodes(control, records:)
    attr = control[:attr].to_s
    case control[:kind]
    when :text then [{ui: "input", attribute: attr}]
    when :number then [{ui: "input", attribute: attr, type: "number"}]
    when :textarea then [{ui: "textarea", attribute: attr}]
    when :toggle
      custom = control[:on] == "1" ? {} : {value: control[:on], unchecked: control[:off]}
      [{ui: control[:ui], attribute: attr}.merge(custom)]
    when :select, :blank_select then [{ui: control[:ui], attribute: attr, options: control[:options]}]
    when :conditional
      [{ui: "conditional", source: control[:source_id], equals: control[:equals], children: nodes(control[:child], records: records)}]
    when :radio then [{ui: "radio_group", attribute: attr, options: control[:options].map { |label, value| {label: label, value: value} }}]
    when :collection then [{ui: "multi_select", attribute: attr, options: records ? TAGS : TAGS.map { |tag| [tag.name, tag.id] }}]
    when :members then control[:values].map { |value| {ui: "checkbox", attribute: attr, value: value, label: value} }
    when :nested then [{ui: "fields_for", association: attr, children: control[:children].flat_map { |c| nodes(c, records: records) }}]
    end
  end

  def built(view, f, node)
    return f.bauplan_ui(node) if node[:ui] == "conditional"
    if node[:ui] == "fields_for"
      return f.fields_for(node[:association].to_sym) { |child| view.safe_join(node[:children].map { |n| built(view, child, n) }) }
    end
    f.public_send(node[:ui], node[:attribute].to_sym, **node.except(:ui, :attribute))
  end

  def render(record, controls, form)
    view = VIEW.empty.extend(BauplanUI::Helper)
    options = {model: record, url: "/projects", namespace: form[:namespace]}.compact
    # Rails goes first: it derives the IDs that conditional sources refer to, even ones declared later.
    rails = view.form_with(**options, scope: form[:scope]) { |f| view.safe_join(controls.map { |c| native(view, f, c) }) }
    tree = {ui: "stack", children: controls.flat_map { |c| nodes(c, records: false) }}
    {
      rails: rails,
      builder: view.form_with(**options, scope: form[:scope], builder: BauplanUI::FormBuilder) do |f|
        view.safe_join(controls.flat_map { |c| nodes(c, records: true) }.map { |n| built(view, f, n) })
      end,
      tree: view.bauplan_ui_form(JSON.parse(tree.to_json), **options, form_scope: form[:scope])
    }.transform_values(&:to_s)
  end

  # ---- what a browser makes of the markup --------------------------------------------------------

  Snapshot = Struct.new(:values, :ids, :options, :all_ids, :dangling, :conditions)

  # The form data set of an untouched form, per the HTML standard, from the parsed document:
  # successful controls in tree order, grouped by name with their order kept.
  def snapshot(html)
    # The standard normalizes newlines before tokenizing. Nokogiri skips that after a bare ampersand.
    form = Nokogiri::HTML5.fragment(html.gsub(/\r\n?/, "\n")).at_css("form") or raise Mismatch, "no form in #{html[0, 200].inspect}"
    values = Hash.new { |hash, key| hash[key] = [] }
    ids = Hash.new { |hash, key| hash[key] = [] }
    options = {}
    form.css("input, textarea, select").each do |el|
      name = el["name"]
      next if name.nil? || name.empty?
      type = el.name == "input" ? (el["type"] || "text").downcase : el.name
      next if %w[submit button reset image file].include?(type)
      toggle = %w[checkbox radio].include?(type)
      ids[toggle ? "#{name} = #{el["value"].inspect}" : name] << el["id"] unless type == "hidden"
      next if el.key?("disabled") || el.ancestors("fieldset").any? { |group| group.key?("disabled") }
      case type
      when "textarea" then values[name] << el.text
      when "select"
        list = el.css("option")
        options[name] = list.map { |o| [o["value"] || o.text, o.text, o.key?("selected"), o.key?("disabled")] }
        chosen = list.select { |o| o.key?("selected") }
        chosen = [chosen.last || list.find { |o| !o.key?("disabled") }].compact unless el.key?("multiple")
        chosen.each { |o| values[name] << (o["value"] || o.text) }
      else
        values[name] << (el["value"] || (toggle ? "on" : "")) if !toggle || el.key?("checked")
      end
    end
    all = form.css("[id]").map { |el| el["id"] }
    dangling = form.css("label[for]").map { |label| label["for"] } - all
    # What each conditional hands to the script: its value and the names of the controls it reads.
    conditions = form.css("fieldset[data-bpu-source]").map do |section|
      source = form.css("[id]").find { |el| el["id"] == section["data-bpu-source"] }
      fields = source && (source.name == "select" ? [source] : source.css("input[type=radio]"))
      [section["data-bpu-source"], section["data-bpu-equals"], fields.to_a.map { |el| el["name"] }.uniq]
    end
    Snapshot.new(values, ids, options, all, dangling, conditions)
  end

  def group?(name, controls)
    controls.any? { |c| %i[radio collection].include?(c[:kind]) && name.include?("[#{c[:attr]}]") }
  end

  def html_text(value) = value.to_s.gsub(/\r\n?/, "\n").tr("\0", "\uFFFD")

  def differences(shots, controls, record)
    rails = shots[:rails]
    found = []
    # The harness must read Rails' own output back as the record, or every comparison below is vacuous.
    controls.each do |c|
      next unless %i[text textarea].include?(c[:kind])
      name, read = rails.values.find { |key, _| key.end_with?("[#{c[:attr]}]") }
      want = [html_text(record.public_send(c[:attr]))]
      found << "oracle: Rails #{c[:kind]} #{name.inspect} reads back #{read.inspect}, record has #{want.inspect}" unless read == want
    end
    shots.each do |variant, shot|
      next if variant == :rails
      # Rails is not held to this: its radio IDs for "live" and "Live" collide.
      duplicate = shot.all_ids.tally.select { |_, count| count > 1 }.keys
      found << "#{variant}: duplicate IDs #{duplicate.inspect}" unless duplicate.empty?
      found << "#{variant}: labels point at missing IDs #{shot.dangling.inspect}" unless shot.dangling.empty?
      (rails.values.keys | shot.values.keys).each do |name|
        next if rails.values[name] == shot.values[name]
        found << "#{variant}: submits #{name} as #{shot.values.fetch(name, :absent).inspect}, Rails submits #{rails.values.fetch(name, :absent).inspect}"
      end
      (rails.ids.keys | shot.ids.keys).reject { |name| group?(name, controls) }.each do |name|
        next if rails.ids[name] == shot.ids[name]
        found << "#{variant}: control #{name} has ID #{shot.ids.fetch(name, :absent).inspect}, Rails has #{rails.ids.fetch(name, :absent).inspect}"
      end
      (rails.options.keys | shot.options.keys).each do |name|
        next if rails.options[name] == shot.options[name]
        found << "#{variant}: options of #{name} are #{shot.options[name].inspect}, Rails has #{rails.options[name].inspect} ([value, label, selected, disabled])"
      end
      wanted = controls.select { |c| c[:kind] == :conditional }.map do |c|
        [c[:source_id], c[:equals], [c[:source_name]]]
      end
      found << "#{variant}: conditionals are #{shot.conditions.inspect}, expected #{wanted.inspect}" unless shot.conditions == wanted
      controls.each do |c|
        next if c[:group_id].nil? || shot.all_ids.include?(c[:group_id])
        found << "#{variant}: no element has the group ID #{c[:group_id].inspect} that Rails derives for #{c[:attr]}"
      end
    end
    found
  end

  def check(property, record, controls, form, input)
    html = render(record, controls, form)
    found = differences(html.transform_values { |source| snapshot(source) }, controls, record)
    return if found.empty?
    dir = ENV.fetch("ARTIFACTS", File.expand_path("../build/differential", __dir__))
    FileUtils.mkdir_p(dir)
    html.each { |variant, source| File.write(File.join(dir, "#{property}-#{variant}.html"), source) }
    report = [*found.map { |line| "  #{line}" }, "record:   #{input.inspect}", "persisted: #{record.persisted?}", "form:     #{form.inspect}",
              "controls: #{controls.map { |c| c.except(:current, :group_id, :source_id, :source_name, :children) }.inspect}",
              "markup:   #{File.join(dir, "#{property}-{rails,builder,tree}.html")}"].join("\n")
    File.write(File.join(dir, "#{property}.txt"), "#{report}\n")
    raise Mismatch, "#{found.length} difference(s) from Rails\n#{report}"
  end

  PROPERTIES = {
    "flat controls submit what Rails submits" => ->(tc) do
      form = form_options(tc)
      record, controls, input = flat_case(tc)
      check("flat", record, controls, form, input)
    end,
    "nested records submit what Rails submits" => ->(tc) do
      form = form_options(tc)
      record, controls, input = nested_case(tc)
      check("nested", record, controls, form, input)
    end,
    "blank options and conditional sources submit what Rails submits" => ->(tc) do
      form = form_options(tc)
      record, controls, input = choice_case(tc)
      check("choices", record, controls, form, input)
    end
  }.freeze

  def run
    settings = ENV["BLOB"] ? {reproduce_failure: ENV["BLOB"]} : {test_cases: Integer(ENV.fetch("CASES", "100"))}
    settings[:seed] = Integer(ENV["SEED"]) if ENV["SEED"] && !ENV["BLOB"]
    chosen = PROPERTIES.select { |name, _| ENV["ONLY"].nil? || name.include?(ENV["ONLY"]) }
    abort "No property matches ONLY=#{ENV["ONLY"]}: #{PROPERTIES.keys.join(", ")}" if chosen.empty?
    failed = chosen.reject do |name, property|
      count = 0
      Hegel.test(**settings) do |tc|
        # Records are saved to exercise persisted forms, then discarded with the case.
        ActiveRecord::Base.transaction do
          property.call(tc)
          raise ActiveRecord::Rollback
        end
        count += 1
      end
      puts "ok    #{name} (#{count} cases)"
      true
    rescue Mismatch, BauplanUI::Invalid, ActiveRecord::ActiveRecordError, ActionView::Template::Error, ArgumentError, NoMethodError => e
      puts "FAIL  #{name}\n#{e.class}: #{e.message}"
      false
    end
    puts "#{chosen.length - failed.length} of #{chosen.length} differential properties hold"
    exit(failed.empty? ? 0 : 1)
  end
end

Differential.run if $PROGRAM_NAME == __FILE__
