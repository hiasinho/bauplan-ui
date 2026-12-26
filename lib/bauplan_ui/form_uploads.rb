# frozen_string_literal: true
require "active_support/number_helper"

module BauplanUI
  # Active Storage defaults for a bound file control: multiple, the direct upload URL and the files to keep.
  module FormUploads
    class << self
      def resolve(builder, attribute, props, path)
        props = direct_upload(builder, props.dup, path)
        record = builder.object
        reflection = record.class.reflect_on_attachment(attribute) if record.class.respond_to?(:reflect_on_attachment)
        return props unless reflection
        many = reflection.macro == :has_many_attached
        if props.fetch(:multiple, many) != many
          BauplanUI.fail_at("#{path}.multiple", "must be #{many} for #{reflection.macro} :#{attribute}")
        end
        props[:multiple] = true if many
        saved = [*record.public_send("#{attribute}_#{many ? "attachments" : "attachment"}")].select(&:persisted?).filter_map(&:blob)
        if props[:ui].to_s == "file_upload" && !props.key?(:files)
          files = files_for(record.public_send(attribute), saved, many)
          # The renderer keeps the required mark and only asks for a file once nothing is kept.
          props[:files] = files unless files.empty?
        elsif saved.any?
          props[:required] = false
        end
        props
      end

      private

      def direct_upload(builder, props, path)
        wanted = props.delete(:direct_upload)
        BauplanUI.fail_at("#{path}.direct_upload", "expected bool, got #{wanted.inspect}") unless [nil, true, false].include?(wanted)
        return props unless wanted
        view = builder.instance_variable_get(:@template)
        routes = [view, (view.main_app if view.respond_to?(:main_app))].find { |r| r.respond_to?(:rails_direct_uploads_url) }
        BauplanUI.fail_at("#{path}.direct_upload", "requires the Active Storage routes") unless routes
        data = props.fetch(:data, {})
        return props unless data.is_a?(Hash) # normalize reports the type
        props[:data] = {"direct-upload-url" => routes.rails_direct_uploads_url}.merge(data.transform_keys(&:to_s))
        props
      end

      # After a failed save the record holds the submitted change. Blobs that never reached the database have
      # no signed ID, so those files must be chosen again; direct uploads and saved files can be kept.
      def files_for(attached, saved, many)
        current = many ? attached.attachments.to_a : [attached.attachment].compact
        pending = current.filter_map(&:blob).select(&:persisted?)
        if many
          (saved | pending).map { |blob| file(blob, pending.include?(blob)) }
        elsif pending.any?
          pending.map { |blob| file(blob, true) }
        else
          saved.map { |blob| file(blob, current.any?) } # replacement lost with the request, or removal requested
        end
      end

      def file(blob, keep)
        name = blob.filename.to_s
        {value: blob.signed_id, label: name.strip.empty? ? "file" : name, keep: keep,
         detail: ActiveSupport::NumberHelper.number_to_human_size(blob.byte_size)}
      end
    end
  end
end
