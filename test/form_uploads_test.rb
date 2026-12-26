# frozen_string_literal: true

require "minitest/autorun"
require "nokogiri"
require_relative "../lib/bauplan_ui"

if ENV["BAUPLAN_UI_UPLOADS_APP"]
  # Real Active Storage models in their own process: a Rails app and its database are global.
  require "tmpdir"
  require "rails"
  require "active_record/railtie"
  require "action_controller/railtie"
  require "active_storage/engine"
  UPLOADS_ROOT = Dir.mktmpdir("bauplan-ui-uploads-")
  Minitest.after_run { FileUtils.remove_entry(UPLOADS_ROOT) }
  ENV["DATABASE_URL"] = "sqlite3::memory:"

  class UploadsApp < Rails::Application
    config.root = UPLOADS_ROOT
    config.load_defaults 8.1
    config.eager_load = false
    config.secret_key_base = "test" * 16
    config.logger = Logger.new(IO::NULL)
    config.active_job.queue_adapter = :test
    config.active_storage.service = :disk
    config.active_storage.service_configurations = {disk: {service: "Disk", root: File.join(UPLOADS_ROOT, "storage")}}
  end
  UploadsApp.initialize!
  ActiveRecord::Migration.verbose = false
  require ActiveStorage::Engine.root.join("db/migrate/20170806125915_create_active_storage_tables")
  CreateActiveStorageTables.migrate(:up)
  ActiveRecord::Schema.define { create_table(:releases) { |t| t.string :title } }

  class Release < ActiveRecord::Base
    has_one_attached :cover
    has_many_attached :stems
    validates :title, presence: true
  end

  class FormUploadsAppTest < Minitest::Test
    Template = Struct.new(:rails_direct_uploads_url)
    Template::URL = "http://test.host/rails/active_storage/direct_uploads"

    def builder(record, view = Template.new(Template::URL))
      ActionView::Helpers::FormBuilder.new(:release, record, view, {})
    end

    def resolve(record, attribute, **props)
      BauplanUI::FormUploads.resolve(builder(record), attribute, {ui: "file_upload", label: "File"}.merge(props), "$")
    end

    def blob(name) = ActiveStorage::Blob.create_and_upload!(io: StringIO.new(name * 300), filename: name)
    def io(name) = {io: StringIO.new(name), filename: name}
    def release(**attributes) = Release.create!(title: "Blue", **attributes).tap(&:reload)
    def kept(props) = props.fetch(:files, []).map { |file| [file[:label], file[:keep]] }

    def params(props, name)
      doc = Nokogiri::HTML5.fragment(BauplanUI.render(props.merge(name: name)))
      pairs = doc.css("input[type=hidden], input[type=checkbox][checked]").map { |input| [input["name"], input["value"]] }
      Rack::Utils.parse_nested_query(URI.encode_www_form(pairs)).fetch("release", {})
    end

    def test_reflection_infers_multiple_and_rejects_a_mismatch
      refute resolve(Release.new, :cover).key?(:multiple)
      assert_equal true, resolve(Release.new, :stems)[:multiple]
      assert_equal true, resolve(Release.new, "stems", ui: "input", type: "file")[:multiple]
      error = assert_raises(BauplanUI::Invalid) { resolve(Release.new, :cover, multiple: true) }
      assert_equal "$.multiple", error.path
      assert_raises(BauplanUI::Invalid) { resolve(Release.new, :stems, multiple: false) }
    end

    def test_saved_files_round_trip_until_they_are_removed
      record = release(cover: blob("a.png"), stems: [blob("x.wav"), blob("y.wav")])
      props = resolve(record, :cover, required: true)
      assert_equal [["a.png", true]], kept(props)
      assert_equal "1.46 KB", props[:files].first[:detail]
      ids = record.stems.map(&:id)
      record.update!(params(props, "release[cover]").merge(params(resolve(record, :stems), "release[stems][]")))
      assert_equal "a.png", record.reload.cover.filename.to_s
      assert_equal ids, record.stems.map(&:id), "kept files keep their attachment rows"

      props = resolve(record, :stems)
      props[:files].first[:keep] = false
      record.update!(params(props, "release[stems][]"))
      assert_equal ["y.wav"], record.reload.stems.map { |stem| stem.filename.to_s }
      props = resolve(record, :cover)
      props[:files].first[:keep] = false
      record.update!(params(props, "release[cover]"))
      refute record.reload.cover.attached?
    end

    def test_failed_save_never_signs_an_unsaved_blob
      fresh = Release.new(cover: io("new.png"), stems: [io("new.wav")])
      refute fresh.valid?
      assert_empty kept(resolve(fresh, :cover))
      assert_empty kept(resolve(fresh, :stems))

      record = release(cover: blob("old.png"), stems: [blob("x.wav"), blob("y.wav")])
      refute record.update(title: "", cover: io("new.png"), stems: [record.stems.first.signed_id, io("new.wav")])
      assert_equal [["old.png", true]], kept(resolve(record, :cover))
      assert_equal [["x.wav", true], ["y.wav", false]], kept(resolve(record, :stems))
    end

    def test_failed_save_remembers_direct_uploads_and_removals
      direct = blob("direct.wav")
      record = release(cover: blob("old.png"), stems: [blob("x.wav")])
      refute record.update(title: "", cover: "", stems: [record.stems.first.signed_id, direct.signed_id, direct.signed_id])
      assert_equal [["old.png", false]], kept(resolve(record, :cover))
      props = resolve(record, :stems)
      assert_equal [["x.wav", true], ["direct.wav", true]], kept(props), "a repeated ID is listed once"
      record.update!(params(props, "release[stems][]").merge(params(resolve(record, :cover), "release[cover]"), title: "Blue"))
      assert_equal %w[direct.wav x.wav], record.reload.stems.map { |stem| stem.filename.to_s }.sort
      refute record.cover.attached?

      pending = Release.new(cover: direct.signed_id)
      assert_equal [["direct.wav", true]], kept(resolve(pending, :cover))
    end

    def test_required_is_met_by_a_saved_file
      record = release(cover: blob("a.png"))
      assert_equal false, resolve(record, :cover, ui: "input", type: "file", required: true)[:required]
      assert_equal true, resolve(Release.new, :cover, ui: "input", type: "file", required: true)[:required]
      refute resolve(record, :cover, ui: "input", type: "file").key?(:files)
      assert_equal [], resolve(record, :cover, files: [])[:files], "explicit files win"
    end

    def test_direct_upload_uses_the_rails_route
      props = {ui: "file_upload", label: "Cover", direct_upload: true, data: {role_hint: "x"}}.freeze
      out = BauplanUI::FormUploads.resolve(builder(Release.new), :cover, props, "$")
      refute out.key?(:direct_upload)
      assert_equal({"direct-upload-url" => Template::URL, "role_hint" => "x"}, out[:data])
      mounted = Struct.new(:main_app).new(Template.new(Template::URL))
      out = BauplanUI::FormUploads.resolve(builder(nil, mounted), :cover, {ui: "input", type: "file", direct_upload: true}, "$")
      assert_equal Template::URL, out[:data]["direct-upload-url"]
      error = assert_raises(BauplanUI::Invalid) { BauplanUI::FormUploads.resolve(builder(nil, Object.new), :cover, props, "$.children[0]") }
      assert_equal "$.children[0].direct_upload", error.path
      assert_equal "$.direct_upload", assert_raises(BauplanUI::Invalid) { resolve(Release.new, :cover, direct_upload: "yes") }.path
      refute resolve(Release.new, :cover, direct_upload: false).key?(:data)
    end
  end
else
  require "open3"
  require "rbconfig"

  class FormUploadsTest < Minitest::Test
    FILES = [{value: "s1", label: "drums.wav", detail: "6 KB"}, {value: "s2", label: "<b>keys</b>.wav", keep: false}].freeze

    def upload(**props) = Nokogiri::HTML5.fragment(BauplanUI.render({ui: :file_upload, id: "stems", label: "Stems"}.merge(props)))

    def test_active_storage
      out, status = Open3.capture2e({"BAUPLAN_UI_UPLOADS_APP" => "1", "RAILS_ENV" => "test"}, RbConfig.ruby, __FILE__)
      assert status.success?, out
    end

    def test_files_are_native_checkboxes_before_the_input
      doc = upload(name: "r[stems][]", multiple: true, required: true, files: FILES)
      inputs = doc.css(".bpu-file-upload > input, .bpu-file-upload > ul input, .bpu-file-drop input")
      assert_equal [["hidden", ""], ["checkbox", "s1"], ["checkbox", "s2"], ["file", nil]], inputs.map { |i| [i["type"], i["value"]] }
      assert_equal ["r[stems][]"], inputs.map { |i| i["name"] }.uniq
      assert_equal [true, false], doc.css("input[type=checkbox]").map { |i| i.key?("checked") }
      assert_equal "Keep <b>keys</b>.wav", doc.css(".bpu-file-keep").last.text
      assert_empty doc.css("b")
      refute doc.at_css("input[type=file]").key?("required")
      assert doc.at_css("[data-bpu-required]")
    end

    def test_required_returns_when_nothing_is_kept
      doc = upload(name: "cover", required: true, files: [FILES.last])
      assert doc.at_css("input[type=file][required]")
      assert_empty upload(name: "cover", files: []).css(".bpu-file-kept, input[type=hidden]")
      disabled = upload(name: "cover", disabled: true, files: [FILES.first])
      assert disabled.css("input").all? { |i| i.key?("disabled") }, "a disabled field must not submit a removal"
    end

    def test_files_are_validated
      {name: {files: [FILES.first]}, files: {name: "cover", files: FILES}}.each do |prop, props|
        assert_equal "$.#{prop}", assert_raises(BauplanUI::Invalid) { BauplanUI.validate(ui: :file_upload, label: "Stems", **props) }.path
      end
      assert_raises(BauplanUI::Invalid) { upload(name: "s[]", multiple: true, files: [FILES.first] * 2) }
    end
  end
end
