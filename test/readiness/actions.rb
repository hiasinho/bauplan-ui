# frozen_string_literal: true
# Native form nodes against a real Rails app: CSRF, verbs, submitters and confirmation.
# Run through test/readiness/native_actions.cjs.
APP_THEME = {accent: '#8a4b2d'}.freeze

ActiveRecord::Schema.define do
  create_table :drawings do |t|
    t.string :title, null: false
    t.text :note
    t.boolean :notify, null: false, default: false
    t.string :status, null: false, default: 'draft'
  end
end

class Drawing < ActiveRecord::Base
  validates :title, length: {minimum: 3}, if: -> { status == 'issued' }
end
Drawing.create!(title: 'Stair core section', note: 'Check the landing height.')

# Only requests that passed CSRF verification reach this log.
ACTION_LOG = []

class ActionsController < ReadinessController
  self.allow_forgery_protection = true
  protect_from_forgery with: :exception
  before_action :drawing
  before_action :record, except: %i[log rejections]

  def show = render(:show)
  def log = render(json: ACTION_LOG)

  def update
    @drawing.assign_attributes(params.require(:drawing).permit(:title, :note, :notify))
    @drawing.status = params[:intent] == 'issue' ? 'issued' : 'draft'
    return render(:show, status: :unprocessable_entity) unless @drawing.save
    done(@drawing.status == 'issued' ? 'Drawing issued' : 'Draft saved')
  end

  def comment = done("Comment added: #{params.require(:comment)}")

  def status
    @drawing.update!(status: params.expect(:status))
    done('Status set')
  end

  def destroy = done('Drawing deleted')

  # The drawing form's second destination: nothing is saved.
  def preview = done("Preview of #{params.require(:drawing).fetch(:title)}")

  def discard
    @drawing.update!(note: '')
    done('Note removed')
  end

  # Invalid trees must fail while rendering, both standalone and inside a Rails form.
  def rejections
    save = {ui: :button, label: 'Save', type: :submit}
    form = {ui: :form, url: '/drawing', method: :patch, children: [save]}
    attempts = {
      nested: -> { BauplanUI.render(form.merge(children: [{ui: :stack, children: [form]}])) },
      bound: -> { view_context.bauplan_ui_form(form, url: '/drawing') },
      missing_method: -> { BauplanUI.render(form.except(:method)) },
      unknown_method: -> { BauplanUI.render(form.merge(method: :head)) },
      protocol_relative: -> { BauplanUI.render(form.merge(url: '//elsewhere.example/drawing')) },
      plain_novalidate: -> { BauplanUI.render(save.merge(type: :button, formnovalidate: true)) }
    }
    errors = attempts.transform_values do |attempt|
      attempt.call
      nil
    rescue BauplanUI::Invalid => e
      e.message
    end
    render json: {errors: errors, standalone: BauplanUI.render(form).to_s}
  end

  private

  def drawing = @drawing = Drawing.first!

  def record
    return if request.get? && !params.key?(:q)
    sent = request.get? ? request.query_parameters : request.request_parameters
    ACTION_LOG << {
      action: action_name, method: request.request_method,
      wire: request.env.fetch('rack.methodoverride.original_method', request.request_method),
      token: sent.key?('authenticity_token'), params: sent.except('authenticity_token', '_method')
    }
  end

  def done(notice)
    redirect_to root_path, status: :see_other, notice: "#{notice} · request #{ACTION_LOG.length}"
  end
end

Rails.application.routes.draw do
  root 'actions#show'
  get '/log', to: 'actions#log'
  get '/rejections', to: 'actions#rejections'
  patch '/drawing', to: 'actions#update'
  delete '/drawing', to: 'actions#destroy'
  delete '/drawing/note', to: 'actions#discard'
  post '/comments', to: 'actions#comment'
  put '/status', to: 'actions#status'
  patch '/preview', to: 'actions#preview'
end
