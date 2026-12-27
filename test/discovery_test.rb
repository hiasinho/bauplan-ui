# frozen_string_literal: true
require "minitest/autorun"
require "open3"
require "rbconfig"
require "tempfile"
require_relative "../lib/bauplan_ui"

class DiscoveryTest < Minitest::Test
  EXTENSION = <<~RUBY
    BauplanUI.compose :discovery_note, kind: :group, required: {title: :text},
      description: "A titled note.", example: {ui: :discovery_note, title: "West studio"} do |p|
      {ui: :card, title: p[:title], children: []}
    end
    BauplanUI.register :discovery_stamp, kind: :content, required: {label: :text},
      description: "A revision stamp.", example: {ui: :discovery_stamp, label: "Rev 3"} do |n|
      span { plain n[:label] }
    end
    # The example leans on a node registered afterwards.
    BauplanUI.compose :discovery_early, kind: :group, slots: {details: [:content]},
      example: {ui: :discovery_early, details: [{ui: :discovery_late}]} do |p|
      {ui: :card, title: "Early", children: p.fetch(:details, [])}
    end
    BauplanUI.register(:discovery_late, kind: :content) { |_| span { plain "Late" } }
  RUBY

  def cli(*args, extension: EXTENSION)
    Tempfile.create(["discovery", ".rb"]) do |file|
      file.write(extension)
      file.close
      Open3.capture3(RbConfig.ruby, File.join(BauplanUI::ROOT, "bin/bauplan-ui"), "-r", file.path, *args)
    end
  end

  def json(*args, **options)
    out, err, status = cli(*args, **options)
    assert status.success?, err
    JSON.parse(out)
  end

  def test_extension_metadata_reaches_contract_and_example
    %w[discovery_note discovery_stamp].each do |name|
      entry = json("contract", name).dig("components", name)
      example = json("example", name)
      assert_equal example, entry["example"]
      assert_equal name, example["ui"]
      refute_empty entry["description"]
      refute entry.key?("metadata")
      out, err, status = Tempfile.create(["example", ".json"]) do |file|
        file.write(JSON.generate(example))
        file.close
        cli("check", file.path)
      end
      assert status.success?, out + err
    end
  end

  def test_misplaced_registration_flag_never_silently_omits_project_nodes
    out, err, status = cli("list", "--details", "-r", "project.rb")
    refute status.success?
    assert_empty out
    assert_includes JSON.parse(err)["detail"], "before the command"
  end

  def test_rails_initializer_reports_why_it_needs_the_host
    out, err, status = cli("list", extension: "Rails.application.config.to_prepare { }")
    refute status.success?
    assert_empty out
    assert_includes JSON.parse(err)["detail"], "BauplanUI.contract in the running Rails app"
  end

  def test_compact_contract
    out, err, status = cli("contract", "discovery_note", "--compact")
    assert status.success?, err
    assert_equal 1, out.lines.size
    entry = JSON.parse(out)
    assert_equal "discovery_note", entry["name"]
    assert_equal "group", entry["kind"]
    assert_equal "A titled note.", entry["description"]
    assert_equal "text", entry.dig("required", "title")
    %w[components icons theme types version].each { |key| refute entry.key?(key), key }

    shipped = json("contract", "--compact", "button")
    assert_equal "button", shipped["name"]
    assert_equal BauplanUI.catalog.dig("button", "notes"), shipped["notes"]
    _, err, status = cli("contract", "--compact")
    refute status.success?
    assert_match "needs a node name", err
  end

  def test_list_details_adds_summaries_without_changing_list
    plain = json("list")
    assert_equal "group", plain["discovery_note"]
    details = json("list", "--details")
    assert_equal plain.keys, details.keys
    assert_equal({"kind" => "group", "summary" => "A titled note."}, details["discovery_note"])
    assert_equal({"kind" => "content"}, details["discovery_late"])
    assert_equal BauplanUI.catalog.dig("button", "description"), details.dig("button", "summary")
  end

  def test_schema_annotates_extensions_only
    defs = json("schema", "discovery_note")["$defs"]
    assert_equal "A titled note.", defs.dig("discovery_note", "description")
    assert_equal [{"ui" => "discovery_note", "title" => "West studio"}], defs.dig("discovery_note", "examples")
    button = BauplanUI.schema("button")["$defs"]["button"]
    refute button.key?("description")
    refute button.key?("examples")
  end

  def test_examples_are_checked_when_read_not_at_boot
    assert_equal "discovery_late", json("example", "discovery_early").dig("details", 0, "ui")

    broken = <<~RUBY
      BauplanUI.compose(:discovery_broken, kind: :group, required: {title: :text},
        example: {ui: :discovery_broken}) { |p| {ui: :card, title: p[:title], children: []} }
      BauplanUI.register(:discovery_raises, kind: :content,
        example: {ui: :discovery_raises}) { |_| raise "no host view" }
    RUBY
    assert json("list", "--details", extension: broken).key?("discovery_broken")
    assert json("contract", "button", extension: broken)
    components = json("contract", extension: broken).fetch("components")
    assert_match "required", components["discovery_broken"]["example_error"]
    assert_match "no host view", components["discovery_raises"]["example_error"]
    refute components["discovery_broken"].key?("example")
    defs = json("schema", "card", extension: broken).fetch("$defs")
    refute defs.fetch("discovery_raises").key?("examples")
    _, err, status = cli("example", "discovery_broken", extension: broken)
    refute status.success?
    failure = JSON.parse(err)
    assert_equal "$.title", failure["path"]
    assert_match "in the discovery_broken example", failure["detail"]
    _, err, status = cli("example", "discovery_raises", extension: broken)
    refute status.success?
    assert_match "in the discovery_raises example: RuntimeError: no host view", JSON.parse(err)["detail"]
  end

  def test_missing_and_unknown_examples_explain_themselves
    _, err, status = cli("example", "discovery_late")
    refute status.success?
    assert_match "discovery_late has no example", err
    _, err, status = cli("example", "discovery_not")
    refute status.success?
    assert_match "Try discovery_note", err
  end

  def test_reserved_extension_keys_fail_on_registration_and_report_json
    [{data: {list: :number}}, {ui: :text}, {aria: :bool}, {"id" => :text}].each do |props|
      assert_raises(ArgumentError) { BauplanUI.register(:bad_prop, kind: :content, required: props) }
      refute BauplanUI.registry.key?("bad_prop")
    end
    out, err, status = cli("check", "--all", extension: 'BauplanUI.register_opener(:pin, required: {type: :text}) {}')
    refute status.success?
    assert_empty err
    assert_match /reserved .*opener/, JSON.parse(out)["issues"].first["message"]
  end

  def test_registration_rejects_unusable_metadata_without_registering
    [{description: " "}, {description: :note}, {example: []}, {example: {ui: :text, text: "Other"}}].each do |bad|
      assert_raises(ArgumentError) { BauplanUI.register(:discovery_rejected, kind: :content, **bad) }
      assert_raises(ArgumentError) { BauplanUI.compose(:discovery_rejected, kind: :content, **bad) {} }
      refute BauplanUI.registry.key?("discovery_rejected")
      refute BauplanUI.recipes.key?("discovery_rejected")
    end
  end

  def test_reads_are_detached_from_registry_and_catalog
    tree = {ui: :discovery_copy, label: "Original"}
    BauplanUI.register(:discovery_copy, kind: :content, required: {label: :text}, example: tree) { |n| span { plain n[:label] } }
    tree[:label] = "Changed"
    BauplanUI.example(:discovery_copy)["label"] = "Changed"
    BauplanUI.contract(:discovery_copy)[:components]["discovery_copy"]["example"]["label"] = "Changed"
    assert_equal "Original", BauplanUI.example(:discovery_copy)["label"]

    shipped = JSON.generate(BauplanUI.catalog)
    BauplanUI.example(:button)["label"] = "Changed"
    BauplanUI.contract("button", compact: true)
    BauplanUI.schema
    BauplanUI.summaries
    assert_equal shipped, JSON.generate(BauplanUI.catalog)
  ensure
    BauplanUI.registry.delete("discovery_copy")
    BauplanUI::View.remove_method(:draw_discovery_copy) if BauplanUI::View.method_defined?(:draw_discovery_copy)
  end
end
